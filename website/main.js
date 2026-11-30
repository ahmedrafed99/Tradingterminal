(() => {
  'use strict';

  const CFG = window.SITE_CONFIG;
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── Storage helpers (private mode / blocked storage must never break the page) ──
  const store = {
    get(key) { try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; } },
    set(key, value) { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } },
    remove(key) { try { sessionStorage.removeItem(key); } catch { /* ignore */ } },
  };
  const SCROLL_KEY = 'site:scrollY';
  const DRAFT_KEY = 'site:partnerDraft';

  // Read the saved scroll before anything renders (rendering would overwrite it)
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const savedScroll = store.get(SCROLL_KEY);

  // ── Config → page ──
  function applyConfig() {
    document.title = `${CFG.brand}: ${CFG.tagline.replace(/\.$/, '').toLowerCase()}`;
    $$('[data-brand]').forEach((el) => { el.textContent = CFG.brand; });
    $$('[data-app-link]').forEach((el) => { el.href = CFG.appUrl; });
    $$('[data-year]').forEach((el) => { el.textContent = String(new Date().getFullYear()); });
    $$('[data-exchange-count]').forEach((el) => { el.textContent = String(CFG.exchanges.length); });

    $('[data-venue-strip]').innerHTML = CFG.exchanges
      .map((x) => `<li title="${esc(x.market)}">${esc(x.name)}${x.mode === 'trade' ? '<small>Trade</small>' : ''}</li>`)
      .join('');
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // ── Scroll: nav border, section reveals, saved position ──
  function setupScroll() {
    const nav = $('.nav');
    let pending = false;
    const onScroll = () => {
      nav.classList.toggle('is-scrolled', window.scrollY > 8);
      if (pending) return;
      pending = true;
      setTimeout(() => { pending = false; store.set(SCROLL_KEY, window.scrollY); }, 200);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', () => store.set(SCROLL_KEY, window.scrollY));
    onScroll();

    if (reduceMotion || !('IntersectionObserver' in window)) return;
    const targets = $$('.feature__head, .shot:not(.shot--hero), .ticks, .tile, .offer__card, .contact__steps, .formcard');
    targets.forEach((el, i) => {
      el.classList.add('inview');
      el.style.transitionDelay = `${(i % 3) * 70}ms`;
    });
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -8% 0px' });
    targets.forEach((el) => io.observe(el));
  }

  // ── Partner form ──
  function setupForm() {
    const form = $('[data-partner-form]');
    const errorEl = $('[data-form-error]');
    const sent = $('[data-sent]');
    const submit = $('.form__submit', form);

    // chips from config
    const chipSets = { venueType: CFG.venueTypes, interest: CFG.interests };
    Object.entries(chipSets).forEach(([name, options]) => {
      $(`[data-chips="${name}"]`).innerHTML = options.map((o) => `
        <label><input type="radio" name="${name}" value="${esc(o)}" /><span>${esc(o)}</span></label>`).join('');
    });

    // restore an unsent draft
    const draft = store.get(DRAFT_KEY);
    if (draft) {
      Object.entries(draft).forEach(([k, v]) => {
        const fields = form.elements[k];
        if (!fields || k === 'trap') return;
        if (fields instanceof RadioNodeList) { [...fields].forEach((r) => { r.checked = r.value === v; }); }
        else fields.value = v;
      });
    }

    const values = () => Object.fromEntries(new FormData(form).entries());
    form.addEventListener('input', (e) => {
      store.set(DRAFT_KEY, values());
      const field = e.target.closest('.field');
      if (field) field.classList.remove('is-invalid');
      errorEl.textContent = '';
    });

    function validate(v) {
      const problems = [];
      const mark = (name) => form.elements[name] && (form.elements[name][0] || form.elements[name]).closest('.field').classList.add('is-invalid');
      if (!v.company?.trim()) { problems.push('company name'); mark('company'); }
      if (!v.name?.trim()) { problems.push('your name'); mark('name'); }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email?.trim() || '')) { problems.push('a valid email'); mark('email'); }
      if (!v.venueType) { problems.push('what you operate'); mark('venueType'); }
      if (!v.interest) { problems.push('what you want to list'); mark('interest'); }
      return problems;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = values();
      const problems = validate(v);
      if (problems.length) { errorEl.textContent = `Please add ${problems.join(', ')}.`; return; }

      form.classList.add('is-sending');
      submit.disabled = true;
      errorEl.textContent = '';
      try {
        const res = await fetch(`${CFG.apiBase}/partners/inquiry`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            company: v.company, name: v.name, email: v.email, website: v.website || '',
            venueType: v.venueType, interest: v.interest, message: v.message || '', trap: v.trap || undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.success) throw new Error(data.errorMessage || 'Could not send your request.');
        store.remove(DRAFT_KEY);
        $('[data-sent-email]').textContent = v.email;
        form.hidden = true;
        sent.hidden = false;
      } catch (err) {
        const fallback = CFG.contactEmail ? ` You can also email us at ${CFG.contactEmail}.` : '';
        errorEl.textContent = (err instanceof TypeError ? 'Could not reach the server. Please try again.' : err.message) + fallback;
      } finally {
        form.classList.remove('is-sending');
        submit.disabled = false;
      }
    });

    $('[data-send-another]').addEventListener('click', () => {
      form.reset();
      sent.hidden = true;
      form.hidden = false;
    });
  }

  applyConfig();
  setupForm();
  setupScroll();

  // Restore the scroll position after the first render
  if (typeof savedScroll === 'number' && savedScroll > 0) {
    requestAnimationFrame(() => window.scrollTo(0, savedScroll));
  }
})();
