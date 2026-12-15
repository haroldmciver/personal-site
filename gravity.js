(function () {
  var button = document.getElementById("gravity-btn");
  var intro = document.querySelector(".intro");
  if (!button || !intro) return;

  var active = false;
  var rafId = null;
  var bodies = [];
  var originalHTML = intro.innerHTML;
  var draggedBody = null;
  var activePointerId = null;
  var dragOffsetX = 0;
  var dragOffsetY = 0;
  var lastPointerX = 0;
  var lastPointerY = 0;
  var pointerVx = 0;
  var pointerVy = 0;
  var gravityX = 0;
  var gravityY = 0.58;
  var baseGravity = 0.58;
  var lastAccel = null;
  var lastShakeTime = 0;
  var sensorsAttached = false;

  function splitParagraphsIntoWords() {
    var paragraphs = intro.querySelectorAll("p:not(.intro-links)");
    paragraphs.forEach(function (p) {
      var text = p.textContent;
      var tokens = text.split(/(\s+)/);
      var frag = document.createDocumentFragment();
      tokens.forEach(function (token) {
        if (!token) return;
        if (/^\s+$/.test(token)) {
          frag.appendChild(document.createTextNode(token));
        } else {
          var span = document.createElement("span");
          span.className = "gravity-word";
          span.textContent = token;
          frag.appendChild(span);
        }
      });
      p.textContent = "";
      p.appendChild(frag);
    });
  }

  function createBodies() {
    var targets = Array.prototype.slice.call(
      intro.querySelectorAll(".gravity-word, .gravity-item")
    );
    var measured = targets.map(function (el) {
      var rect = el.getBoundingClientRect();
      return { el: el, rect: rect };
    });

    // Lock container dimensions so nothing shifts while converting to fixed
    var container = document.querySelector(".container");
    if (container) {
      var cRect = container.getBoundingClientRect();
      container.style.minHeight = cRect.height + "px";
    }

    document.documentElement.style.overflow = "hidden";
    document.body.style.overflow = "hidden";
    document.body.style.touchAction = "none";

    return measured.map(function (item) {
      var el = item.el;
      var rect = item.rect;

      el.classList.add("gravity-body");
      el.style.position = "fixed";
      el.style.left = "0px";
      el.style.top = "0px";
      el.style.margin = "0";
      el.style.width = rect.width + "px";
      el.style.height = rect.height + "px";
      el.style.zIndex = "100";
      el.style.transform = "translate3d(" + rect.left + "px, " + rect.top + "px, 0) rotate(0deg)";

      // Prevent accidental link navigation while dragging fallen icons
      if (el.tagName === "A") {
        el.addEventListener("click", preventClickDuringGravity);
      }

      var isWord = el.classList.contains("gravity-word");

      return {
        el: el,
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        colWidth: rect.width,
        colHeight: isWord ? rect.height * 0.8 : rect.height,
        vx: (Math.random() - 0.5) * 4.5,
        vy: -Math.random() * 2.5,
        angle: 0,
        angularVelocity: (Math.random() - 0.5) * 0.09,
        restitution: 0.42 + Math.random() * 0.22
      };
    });
  }

  function preventClickDuringGravity(e) {
    if (active) e.preventDefault();
  }

  function clampBodyToBounds(b, ceiling, floor, maxWidth) {
    var cos = Math.abs(Math.cos(b.angle));
    var sin = Math.abs(Math.sin(b.angle));
    var halfW = (b.colWidth * cos + b.colHeight * sin) * 0.5;
    var halfH = (b.colWidth * sin + b.colHeight * cos) * 0.5;
    var cx = b.x + b.width * 0.5;
    var cy = b.y + b.height * 0.5;

    var minCx = 2 + halfW;
    var maxCx = maxWidth - 2 - halfW;
    var minCy = ceiling + halfH;
    var maxCy = floor - halfH;

    if (cx < minCx) {
      b.x = minCx - b.width * 0.5;
      b.vx = Math.abs(b.vx) > 0.8 ? Math.abs(b.vx) * b.restitution : 0;
      if (gravityX < 0) b.vy *= 0.86;
      b.angularVelocity *= 0.82;
    } else if (cx > maxCx) {
      b.x = maxCx - b.width * 0.5;
      b.vx = Math.abs(b.vx) > 0.8 ? -Math.abs(b.vx) * b.restitution : 0;
      if (gravityX > 0) b.vy *= 0.86;
      b.angularVelocity *= 0.82;
    }

    if (cy < minCy) {
      b.y = minCy - b.height * 0.5;
      b.vy = Math.abs(b.vy) > 1.1 ? Math.abs(b.vy) * b.restitution : 0;
      if (gravityY < 0) b.vx *= 0.86;
      b.angularVelocity *= 0.8;
    } else if (cy > maxCy) {
      b.y = maxCy - b.height * 0.5;
      b.vy = Math.abs(b.vy) > 1.1 ? -Math.abs(b.vy) * b.restitution : 0;
      if (gravityY > 0) b.vx *= 0.86;
      b.angularVelocity *= 0.8;
    }
  }

  function testOBBOverlap(a, b) {
    var aCos = Math.cos(a.angle);
    var aSin = Math.sin(a.angle);
    var bCos = Math.cos(b.angle);
    var bSin = Math.sin(b.angle);

    var aHw = a.colWidth * 0.5;
    var aHh = a.colHeight * 0.5;
    var bHw = b.colWidth * 0.5;
    var bHh = b.colHeight * 0.5;

    var dx = (b.x + b.width * 0.5) - (a.x + a.width * 0.5);
    var dy = (b.y + b.height * 0.5) - (a.y + a.height * 0.5);

    var axesX = [aCos, -aSin, bCos, -bSin];
    var axesY = [aSin, aCos, bSin, bCos];

    var minOverlap = Infinity;
    var bestAx = 0;
    var bestAy = 0;

    for (var k = 0; k < 4; k += 1) {
      var ax = axesX[k];
      var ay = axesY[k];

      var projA =
        aHw * Math.abs(ax * aCos + ay * aSin) +
        aHh * Math.abs(ax * -aSin + ay * aCos);
      var projB =
        bHw * Math.abs(ax * bCos + ay * bSin) +
        bHh * Math.abs(ax * -bSin + ay * bCos);

      var dist = dx * ax + dy * ay;
      var overlap = projA + projB - Math.abs(dist);
      if (overlap <= 0) return null;

      if (overlap < minOverlap) {
        minOverlap = overlap;
        var dir = dist < 0 ? -1 : 1;
        bestAx = ax * dir;
        bestAy = ay * dir;
      }
    }

    return { overlap: minOverlap, nx: bestAx, ny: bestAy };
  }

  function resolveCollisions(ceiling, floor, maxWidth) {
    var n = bodies.length;
    var iterations = 6;

    for (var iter = 0; iter < iterations; iter += 1) {
      for (var i = 0; i < n; i += 1) {
        var a = bodies[i];
        for (var j = i + 1; j < n; j += 1) {
          var b = bodies[j];
          var hit = testOBBOverlap(a, b);
          if (!hit) continue;

          var push = hit.overlap * 0.5;
          if (a !== draggedBody) {
            a.x -= hit.nx * push;
            a.y -= hit.ny * push;
          }
          if (b !== draggedBody) {
            b.x += hit.nx * push;
            b.y += hit.ny * push;
          }

          if (iter === 0) {
            var rvx = b.vx - a.vx;
            var rvy = b.vy - a.vy;
            var velAlongNormal = rvx * hit.nx + rvy * hit.ny;
            if (velAlongNormal < 0) {
              var impulse = velAlongNormal * 0.45;
              if (a !== draggedBody) {
                a.vx += hit.nx * impulse;
                a.vy += hit.ny * impulse;
                a.vx *= 0.94;
                a.angularVelocity *= 0.88;
              }
              if (b !== draggedBody) {
                b.vx -= hit.nx * impulse;
                b.vy -= hit.ny * impulse;
                b.vx *= 0.94;
                b.angularVelocity *= 0.88;
              }
            }
          }
        }

        if (a !== draggedBody) {
          clampBodyToBounds(a, ceiling, floor, maxWidth);
        }
      }
    }
  }

  function startSimulation() {
    var lastTime = performance.now();

    function step(now) {
      if (!active) return;
      var dt = Math.min((now - lastTime) / 16.667, 2.5);
      lastTime = now;

      var floor = window.innerHeight - 6;
      var ceiling = 4;
      var maxWidth = window.innerWidth;

      for (var i = 0; i < bodies.length; i += 1) {
        var b = bodies[i];
        if (b === draggedBody) continue;

        b.vy += gravityY * dt;
        b.vx += gravityX * dt;
        b.vx *= 0.996;
        b.vy *= 0.996;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.angle += b.angularVelocity * dt;

        clampBodyToBounds(b, ceiling, floor, maxWidth);

        if (Math.abs(b.vx) < 0.05) b.vx = 0;
        if (Math.abs(b.angularVelocity) < 0.002) b.angularVelocity = 0;
      }

      resolveCollisions(ceiling, floor, maxWidth);

      for (var j = 0; j < bodies.length; j += 1) {
        var body = bodies[j];
        body.el.style.transform =
          "translate3d(" +
          body.x.toFixed(1) +
          "px, " +
          body.y.toFixed(1) +
          "px, 0) rotate(" +
          body.angle.toFixed(3) +
          "rad)";
      }

      rafId = window.requestAnimationFrame(step);
    }

    rafId = window.requestAnimationFrame(step);
  }

  function onPointerDown(e) {
    if (!active || draggedBody) return;
    var target = e.target.closest(".gravity-body");
    if (!target) return;

    for (var i = 0; i < bodies.length; i += 1) {
      if (bodies[i].el === target) {
        draggedBody = bodies[i];
        activePointerId = e.pointerId;
        dragOffsetX = e.clientX - draggedBody.x;
        dragOffsetY = e.clientY - draggedBody.y;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        pointerVx = 0;
        pointerVy = 0;
        draggedBody.vx = 0;
        draggedBody.vy = 0;
        draggedBody.angularVelocity = 0;
        if (target.setPointerCapture && e.pointerId !== undefined) {
          try {
            target.setPointerCapture(e.pointerId);
          } catch (err) {}
        }
        e.preventDefault();
        break;
      }
    }
  }

  function onPointerMove(e) {
    if (!draggedBody) return;
    if (activePointerId !== null && e.pointerId !== activePointerId) return;
    pointerVx = (e.clientX - lastPointerX) * 0.65;
    pointerVy = (e.clientY - lastPointerY) * 0.65;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;
    draggedBody.x = e.clientX - dragOffsetX;
    draggedBody.y = e.clientY - dragOffsetY;
    e.preventDefault();
  }

  function onPointerUp(e) {
    if (!draggedBody) return;
    if (activePointerId !== null && e && e.pointerId !== undefined && e.pointerId !== activePointerId) return;
    if (draggedBody.el.releasePointerCapture && activePointerId !== null) {
      try {
        draggedBody.el.releasePointerCapture(activePointerId);
      } catch (err) {}
    }
    draggedBody.vx = Math.max(-22, Math.min(22, pointerVx));
    draggedBody.vy = Math.max(-22, Math.min(22, pointerVy));
    draggedBody.angularVelocity = draggedBody.vx * 0.015;
    draggedBody = null;
    activePointerId = null;
  }

  function preventTouchScroll(e) {
    if (active && (draggedBody || (e.target && e.target.closest(".gravity-body")))) {
      e.preventDefault();
    }
  }

  function getScreenAngle() {
    if (window.screen && window.screen.orientation && typeof window.screen.orientation.angle === "number") {
      return window.screen.orientation.angle;
    }
    if (typeof window.orientation === "number") {
      return window.orientation;
    }
    return 0;
  }

  function onDeviceOrientation(e) {
    if (!active || e.beta === null || e.gamma === null) return;

    var betaRad = (e.beta * Math.PI) / 180;
    var gammaRad = (e.gamma * Math.PI) / 180;

    // Raw phone-frame gravity: tilting right increases gamma, tilting upright increases beta
    var rawX = Math.sin(gammaRad);
    var rawY = Math.sin(betaRad);

    // Rotate vector to match current screen orientation
    var angle = getScreenAngle();
    var gx = rawX;
    var gy = rawY;
    if (angle === 90) {
      gx = -rawY;
      gy = rawX;
    } else if (angle === -90 || angle === 270) {
      gx = rawY;
      gy = -rawX;
    } else if (angle === 180) {
      gx = -rawX;
      gy = -rawY;
    }

    var mag = Math.hypot(gx, gy);
    if (mag > 0.08) {
      var scale = Math.min(mag, 1) * baseGravity / mag;
      gravityX = gx * scale;
      gravityY = gy * scale;
    } else {
      gravityX = 0;
      gravityY = baseGravity * 0.25;
    }
  }

  function onDeviceMotion(e) {
    if (!active) return;
    var acc = e.acceleration && e.acceleration.x !== null
      ? e.acceleration
      : e.accelerationIncludingGravity;
    if (!acc || acc.x === null) return;

    if (lastAccel) {
      var dx = acc.x - lastAccel.x;
      var dy = acc.y - lastAccel.y;
      var dz = acc.z - lastAccel.z;
      var delta = Math.hypot(dx, dy, dz);
      var now = performance.now();

      if (delta > 16 && now - lastShakeTime > 320) {
        lastShakeTime = now;
        var strength = Math.min(delta * 0.45, 18);
        for (var i = 0; i < bodies.length; i += 1) {
          var b = bodies[i];
          if (b === draggedBody) continue;
          b.vx += (Math.random() - 0.5) * strength;
          b.vy += (Math.random() - 0.5) * strength - gravityY * 6;
          b.angularVelocity += (Math.random() - 0.5) * 0.16;
        }
      }
    }

    lastAccel = { x: acc.x, y: acc.y, z: acc.z };
  }

  function attachSensors() {
    if (sensorsAttached) return;
    sensorsAttached = true;
    window.addEventListener("deviceorientation", onDeviceOrientation);
    window.addEventListener("devicemotion", onDeviceMotion);
  }

  function detachSensors() {
    if (!sensorsAttached) return;
    sensorsAttached = false;
    window.removeEventListener("deviceorientation", onDeviceOrientation);
    window.removeEventListener("devicemotion", onDeviceMotion);
    lastAccel = null;
    gravityX = 0;
    gravityY = baseGravity;
  }

  function requestSensorPermissions() {
    var requests = [];
    if (typeof DeviceOrientationEvent !== "undefined" &&
        typeof DeviceOrientationEvent.requestPermission === "function") {
      requests.push(
        DeviceOrientationEvent.requestPermission().catch(function () { return "denied"; })
      );
    }
    if (typeof DeviceMotionEvent !== "undefined" &&
        typeof DeviceMotionEvent.requestPermission === "function") {
      requests.push(
        DeviceMotionEvent.requestPermission().catch(function () { return "denied"; })
      );
    }
    if (requests.length === 0) {
      attachSensors();
      return;
    }
    Promise.all(requests).then(function (results) {
      if (results.some(function (r) { return r === "granted"; })) {
        attachSensors();
      }
    });
  }

  function activateGravity() {
    active = true;
    gravityX = 0;
    gravityY = baseGravity;
    splitParagraphsIntoWords();
    bodies = createBodies();

    button.textContent = "reset";
    button.classList.add("gravity-btn--floating");
    document.body.appendChild(button);

    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove, { passive: false });
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    window.addEventListener("touchmove", preventTouchScroll, { passive: false });

    startSimulation();
  }

  function resetGravity() {
    active = false;
    draggedBody = null;
    activePointerId = null;
    detachSensors();
    if (rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }

    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    window.removeEventListener("touchmove", preventTouchScroll);

    document.documentElement.style.overflow = "";
    document.body.style.overflow = "";
    document.body.style.touchAction = "";
    var container = document.querySelector(".container");
    if (container) container.style.minHeight = "";

    intro.innerHTML = originalHTML;
    bodies = [];

    button = document.getElementById("gravity-btn");
    var floatingBtn = document.querySelector("body > #gravity-btn");
    if (floatingBtn && floatingBtn !== button) {
      floatingBtn.remove();
    }
    if (button) {
      button.addEventListener("click", handleButtonClick);
    }
  }

  function handleButtonClick() {
    if (!active) {
      requestSensorPermissions();
      activateGravity();
    } else {
      resetGravity();
    }
  }

  button.addEventListener("click", handleButtonClick);
})();
