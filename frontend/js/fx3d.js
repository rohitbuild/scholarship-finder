/* Lightweight GPU-accelerated 3D motion & ambient Web/Canvas engine (zero CDN deps) */
(function () {
  const prefersReduced =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 1. Ambient 3D Perspective Particle Mesh inside #hero-canvas */
  let canvasRaf = 0;
  function initHeroCanvas() {
    if (prefersReduced) return;
    if (canvasRaf) cancelAnimationFrame(canvasRaf);
    const canvas = document.getElementById("hero-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let w = 0, h = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const COUNT = 44;
    const nodes = Array.from({ length: COUNT }, () => ({
      x: (Math.random() - 0.5) * 2.2,
      y: (Math.random() - 0.5) * 1.4,
      z: Math.random() * 1.5 + 0.4,
      vx: (Math.random() - 0.5) * 0.0014,
      vy: (Math.random() - 0.5) * 0.0014,
    }));

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      w = Math.max(300, rect.width);
      h = Math.max(240, rect.height);
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();

    const onResize = () => resize();
    const onMove = (e) => {
      const rect = canvas.getBoundingClientRect();
      mouse.tx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      mouse.ty = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
    };
    window.addEventListener("resize", onResize);
    canvas.parentElement.addEventListener("pointermove", onMove);

    function draw() {
      if (!document.body.contains(canvas)) {
        window.removeEventListener("resize", onResize);
        return;
      }
      mouse.x += (mouse.tx - mouse.x) * 0.06;
      mouse.y += (mouse.ty - mouse.y) * 0.06;
      ctx.clearRect(0, 0, w, h);

      const dark = document.documentElement.getAttribute("data-theme") === "dark";
      const projected = [];
      for (const n of nodes) {
        n.x += n.vx;
        n.y += n.vy;
        if (n.x > 1.2 || n.x < -1.2) n.vx *= -1;
        if (n.y > 0.8 || n.y < -0.8) n.vy *= -1;

        const rx = n.x + mouse.x * 0.14 * (2.0 - n.z);
        const ry = n.y + mouse.y * 0.10 * (2.0 - n.z);
        const scale = 320 / (n.z * 280 + 180);
        projected.push({
          sx: w * 0.5 + rx * w * 0.45 * scale,
          sy: h * 0.5 + ry * h * 0.48 * scale,
          r: Math.max(1.1, 2.7 * scale),
          a: Math.min(0.85, 0.25 + (1.9 - n.z) * 0.35),
        });
      }

      // Draw connecting depth lines
      for (let i = 0; i < projected.length; i++) {
        for (let j = i + 1; j < projected.length; j++) {
          const a = projected[i], b = projected[j];
          const dx = a.sx - b.sx, dy = a.sy - b.sy;
          const dist = Math.hypot(dx, dy);
          if (dist < 118) {
            const alpha = (1 - dist / 118) * (dark ? 0.22 : 0.16);
            ctx.strokeStyle = dark
              ? `rgba(96, 165, 250, ${alpha.toFixed(3)})`
              : `rgba(147, 197, 253, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(a.sx, a.sy);
            ctx.lineTo(b.sx, b.sy);
            ctx.stroke();
          }
        }
      }

      for (const p of projected) {
        ctx.fillStyle = dark
          ? `rgba(56, 189, 248, ${p.a.toFixed(3)})`
          : `rgba(191, 219, 254, ${p.a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      canvasRaf = requestAnimationFrame(draw);
    }
    draw();
  }

  /* 2. Interactive 3D Floating Hero Card Stage */
  function initHero3DStage() {
    const stage = document.getElementById("hero-3d-stage");
    if (!stage || prefersReduced) return;
    stage.addEventListener("pointermove", (e) => {
      const r = stage.getBoundingClientRect();
      const px = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
      const py = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
      stage.style.setProperty("--rx", `${(-py * 16).toFixed(2)}deg`);
      stage.style.setProperty("--ry", `${(px * 18).toFixed(2)}deg`);
    });
    stage.addEventListener("pointerleave", () => {
      stage.style.setProperty("--rx", "5deg");
      stage.style.setProperty("--ry", "-8deg");
    });
  }

  /* 3. Smooth 3D Perspective Tilt + Specular Glare on Cards */
  function initTiltCards() {
    if (prefersReduced) return;
    const cards = document.querySelectorAll(".sch-card, .portal-card, .dash-kpi, .google-pack-card, .history-card");
    cards.forEach((card) => {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = "1";
      card.addEventListener("pointermove", (e) => {
        if (window.innerWidth < 860) return;
        const r = card.getBoundingClientRect();
        const x = (e.clientX - r.left) / Math.max(1, r.width);
        const y = (e.clientY - r.top) / Math.max(1, r.height);
        const rx = (0.5 - y) * 6;
        const ry = (x - 0.5) * 7;
        card.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg) translateY(-2px)`;
        card.style.setProperty("--gx", `${(x * 100).toFixed(1)}%`);
        card.style.setProperty("--gy", `${(y * 100).toFixed(1)}%`);
      });
      card.addEventListener("pointerleave", () => {
        card.style.transform = "";
      });
    });
  }

  /* 4. Animated Rolling Counters */
  function animateCounters() {
    const els = document.querySelectorAll("[data-count-to]");
    els.forEach((el) => {
      if (el.dataset.counted) return;
      const target = Number(el.getAttribute("data-count-to") || "0");
      if (prefersReduced || !Number.isFinite(target) || target === 0) {
        el.textContent = String(target);
        return;
      }
      el.dataset.counted = "1";
      const start = performance.now();
      const dur = 680;
      function tick(now) {
        const t = Math.min(1, (now - start) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        el.textContent = Math.round(target * eased).toLocaleString();
        if (t < 1) requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
  }

  /* 5. Staggered Scroll Reveal */
  function initReveals() {
    const items = document.querySelectorAll(".reveal");
    if (prefersReduced || !("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("in"));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            en.target.classList.add("in");
            io.unobserve(en.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    items.forEach((el) => io.observe(el));
  }

  window.SFFx = {
    refresh() {
      initHeroCanvas();
      initHero3DStage();
      initTiltCards();
      animateCounters();
      initReveals();
    },
  };
})();
