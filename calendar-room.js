/* The Calendar (RAY, 18 Nov): a month grid with an icon on every day that has something scheduled.
   Sources: filed poker nights, member birthdays, football fixtures, members' own events (calendar-events.sql).
   Moved out of room.html onto the Yard wall (RAY, 23 Nov): FY_RENDER_CALENDAR(B, card) draws into card
   and puts the Create event box right after it. B is what Barn.open returned. */
window.FY_RENDER_CALENDAR = async function (B, card) {
  if (!card) return;
  const esc = FY.esc;
  let events = [], members = [], pools = [], mine = [];
  const load = async () => {
    [events, members, pools, mine] = await Promise.all([
      FY.q('event').select('type_key,played_at').is('voided_at', null).then(r => r.data || []).catch(() => []),
      FY.q('member').select('id,nickname,birth_day,birth_month,avatar,avatar_url,character_id,icon_slot,user_id').then(r => r.data || []).catch(() => []),
      FY.q('pool').select('fixture,kickoff').then(r => r.data || []).catch(() => []),
      // end_date / tagged / image_path come from calendar-range-tags.sql; before it runs, fall back to the old columns.
      FY.q('cal_event').select('id,created_by,title,event_date,end_date,event_time,note,icon,tagged,image_path').then(r => { if (r.error) throw r.error; return r.data || []; })
        .catch(() => FY.q('cal_event').select('id,created_by,title,event_date,event_time,note,icon').then(r => r.data || []).catch(() => [])),
    ]);
  };
  await load();
  const byId = id => members.find(m => m.id === id);
  // Event pictures are in the private 'events' bucket: signed URLs, made once per path and kept for the visit.
  const EV_BUCKET = 'events', signed = {};
  const picUrl = async path => {
    if (!path) return null;
    if (!signed[path]) signed[path] = FY.sb.storage.from(EV_BUCKET).createSignedUrl(path, 3600).then(r => r.data ? r.data.signedUrl : null).catch(() => null);
    return signed[path];
  };
  // Phone photos are big: shrink to 1600px on the long side, JPEG, before upload.
  const shrink = file => new Promise((res, rej) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => b ? res(b) : rej(new Error('Could not read that picture.')), 'image/jpeg', .85);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("That picture format isn't supported. Use JPG or PNG.")); };
    img.src = url;
  });
  const KIND = { poker: { icon: 'ph ph-club', label: 'Poker night' }, birthday: { icon: 'ph ph-cake', label: 'Birthday' }, football: { icon: 'ph ph-soccer-ball', label: 'Football' }, other: { icon: 'ph ph-star', label: 'Other' } };
  const dayKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const itemsFor = (year, month) => {
    const out = {}; const add = (k, kind, text, extra) => (out[k] = out[k] || []).push({ kind, text, ...(extra || {}) });
    events.filter(e => e.type_key === 'poker').forEach(e => { const d = new Date(e.played_at); if (d.getFullYear() === year && d.getMonth() === month) add(dayKey(d), 'poker', 'Poker night'); });
    pools.forEach(p => { const d = new Date(p.kickoff); if (d.getFullYear() === year && d.getMonth() === month) add(dayKey(d), 'football', p.fixture); });
    members.forEach(m => { if (m.birth_day && m.birth_month && m.birth_month - 1 === month) add(dayKey(new Date(year, month, m.birth_day)), 'birthday', m.nickname + "'s birthday", { m }); });
    // A From/To event shows on every day it covers that falls in this month (RAY, 11 Dec).
    mine.forEach(e => {
      const d = new Date(e.event_date + 'T12:00:00'), last = new Date((e.end_date || e.event_date) + 'T12:00:00');
      for (; d <= last; d.setDate(d.getDate() + 1)) if (d.getFullYear() === year && d.getMonth() === month) add(dayKey(d), KIND[e.icon] ? e.icon : 'other', e.title, { ev: e });
    });
    Object.values(out).forEach(list => list.sort((a, b) => (b.kind === 'birthday') - (a.kind === 'birthday') || ((a.ev && a.ev.event_time) || '').localeCompare((b.ev && b.ev.event_time) || '')));   // birthday first: its cake sits top left
    return out;
  };
  const now = new Date(); let y = now.getFullYear(), mo = now.getMonth(), picked = null, editing = null;
  if (!document.getElementById('cal-css')) {
    const st = document.createElement('style'); st.id = 'cal-css';
    st.textContent = `.cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:.2rem}
      .cal-dow{text-align:center;font-size:var(--fs-xs);letter-spacing:.04em;text-transform:uppercase;color:var(--fy-text-label);padding:.25rem 0}
      .cal-day{position:relative;min-height:2.5rem;box-sizing:border-box;padding:.15rem .2rem;border:1px solid var(--rule-teal);border-radius:8px;background:transparent;color:var(--fy-text-secondary);font:inherit;font-size:var(--fs-xs);text-align:left;cursor:pointer;display:flex;flex-direction:column;gap:.1rem}
      .cal-day.out{opacity:.35;cursor:default}.cal-day.has{border-color:var(--neon-teal)}.cal-day.today{border-color:var(--neon-pink-tube);box-shadow:var(--glow-pink)}.cal-day.sel{background:rgba(95,211,207,.12)}
      .cal-ic{display:flex;flex-wrap:wrap;gap:.1rem;font-size:var(--fs-sm);line-height:1}
      .cal-day.bday{overflow:hidden}.cal-day .cal-bimg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;pointer-events:none}
      .cal-day.bday>span{position:relative;z-index:1;color:#fff;text-shadow:0 0 3px #000,0 0 6px #000}
      .cal-day.bday .cal-ic{position:absolute;top:.15rem;left:.2rem}.cal-day.bday>span:not(.cal-ic){align-self:flex-end}
      .cal-ic .poker,.cal-lg .poker{color:var(--neon-pink-text)}.cal-ic .birthday,.cal-lg .birthday{color:#ffd84a}.cal-ic .football,.cal-lg .football{color:var(--neon-green-text)}.cal-ic .party,.cal-lg .party{color:#c9a7ff}.cal-ic .other,.cal-lg .other,.cal-row .other{color:var(--neon-teal);background:none;width:auto;height:auto}   /* a site-wide .other rule paints a teal square otherwise */
      /* Month card at half size (RAY, 23 Nov): cells about 40px, text no smaller than --fs-xs. */
      .cal-row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;font-size:var(--fs-body)}.cal-row .rowbtn{min-height:2rem}
      #cal-form{display:flex;flex-direction:column;gap:12px}#cal-form .two{display:flex;gap:10px;flex-wrap:wrap}#cal-form .two>*{flex:1 1 9rem}
      /* Tagged faces in a cell, and the tag chips in the form (RAY, 11 Dec). */
      .cal-tags{display:flex;align-items:center;margin-top:auto;max-width:100%;overflow:hidden;font-size:var(--fs-xs);line-height:1;white-space:nowrap}.cal-tags>span{margin-left:.1rem}.cal-tags img+img{margin-left:-.35rem}.cal-tags img{flex:none;width:clamp(.8rem,38%,1.1rem);height:auto;aspect-ratio:1;border-radius:50%;object-fit:cover;border:1px solid var(--neon-teal);box-sizing:border-box}
      .cal-day.bday .cal-tags{position:absolute;right:.15rem;bottom:.15rem;z-index:1}
      .cal-chips{display:flex;flex-wrap:wrap;gap:6px}.cal-chip{display:inline-flex;align-items:center;gap:6px;min-height:40px;padding:2px 10px 2px 4px;border:1px solid var(--rule-teal);border-radius:999px;background:none;color:var(--fy-text-secondary);font:inherit;font-size:var(--fs-sm);cursor:pointer}
      .cal-chip img{width:28px;height:28px;border-radius:50%;object-fit:cover}.cal-chip[aria-pressed=true]{border-color:var(--neon-teal);color:var(--fy-text);background:rgba(95,211,207,.14)}
      .cal-pic{display:block;max-width:min(100%,22rem);max-height:14rem;border-radius:8px;object-fit:cover}
      .cal-nav{min-height:2rem;min-width:2rem;padding:0 .4rem}
      /* Wide screens: month card left, Create event right (RAY, 23 Nov). The container is the outer wrapper, not a
         sized box (a box that is both ignores its own width); media query as the fallback. Stacked below 46rem. */
      .cal-cols-wrap{container-type:inline-size;width:100%;min-width:0}
      .cal-cols{display:flex;flex-direction:column;gap:14px;min-width:0}
      @container (min-width: 46rem){.cal-cols{display:grid;grid-template-columns:minmax(17rem,360px) minmax(0,1fr);align-items:start}}
      @supports not (container-type:inline-size){@media (min-width:1000px){.cal-cols{display:grid;grid-template-columns:minmax(17rem,360px) minmax(0,1fr);align-items:start}}}`;
    document.head.appendChild(st);
  }
  const draw = () => {
    const items = itemsFor(y, mo), first = new Date(y, mo, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, mo + 1, 0).getDate();
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<span class="cal-day out" aria-hidden="true"></span>');
    for (let d = 1; d <= days; d++) {
      const k = dayKey(new Date(y, mo, d)), it = items[k] || [], today = k === dayKey(now);
      const bd = it.find(x => x.kind === 'birthday');   // a member's birthday: their icon fills the cell (RAY, 24 Nov)
      const tags = [...new Set(it.flatMap(x => (x.ev && x.ev.tagged) || []))].map(byId).filter(Boolean);   // tagged members: their faces sit in the cell
      cells.push(`<button type="button" class="cal-day${it.length ? ' has' : ''}${bd ? ' bday' : ''}${today ? ' today' : ''}${picked === k ? ' sel' : ''}" data-day="${k}" aria-label="${d} ${first.toLocaleString('en-GB', { month: 'long' })}${it.length ? ', ' + it.map(x => x.text).join(', ') : ''}">
        ${bd ? `<img class="cal-bimg" src="${esc(FY.face(bd.m, 48))}" alt="">` : ''}<span>${d}</span><span class="cal-ic">${it.slice(0, 3).map(x => `<i class="${KIND[x.kind].icon} ${x.kind}" title="${esc(x.text)}"></i>`).join('')}${it.length > 3 ? `<span style="font-size:var(--fs-xs)">+${it.length - 3}</span>` : ''}</span>${tags.length ? `<span class="cal-tags" title="${esc(tags.map(m => m.nickname).join(', '))}">${tags.slice(0, 2).map(m => `<img src="${esc(FY.face(m, 24))}" alt="">`).join('')}${tags.length > 2 ? `<span>+${tags.length - 2}</span>` : ''}</span>` : ''}</button>`);
    }
    // Real session: the creator, or an admin. Previewing a named member: only that member's own events. Previewing a
    // generic member: nobody's (the preview wears your id, so it must not inherit your edit rights).
    const canEdit = x => x.ev && (B.preview ? (Barn.previewMemberId() ? x.ev.created_by === Barn.previewMemberId() : false) : (x.ev.created_by === B.me.id || B.leader));
    const hhmm = t => (t || '').slice(0, 5);
    const shortDay = s => new Date(s + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
    const detail = picked ? `<div style="border-top:1px solid var(--rule-teal);padding-top:10px;display:flex;flex-direction:column;gap:6px">
      <span style="font-size:var(--fs-xs);letter-spacing:.1em;text-transform:uppercase;color:var(--fy-text-label)">${new Date(picked + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      ${(items[picked] || []).map(x => `<div class="cal-row"><i class="${KIND[x.kind].icon} ${x.kind}" style="font-size:1.2rem"></i><span style="flex:1;min-width:8rem"><strong>${esc(x.text)}</strong>${x.ev && x.ev.event_time ? ` <span style="color:var(--fy-text-label)">${hhmm(x.ev.event_time)}</span>` : ''}${x.ev && x.ev.end_date ? `<br><span style="color:var(--fy-text-label);font-size:var(--fs-sm)">${shortDay(x.ev.event_date)} to ${shortDay(x.ev.end_date)}</span>` : ''}${x.ev && x.ev.note ? `<br><span style="color:var(--fy-text-secondary);font-size:var(--fs-sm)">${esc(x.ev.note)}</span>` : ''}
        ${x.ev && (x.ev.tagged || []).length ? `<span style="display:flex;flex-wrap:wrap;gap:8px;margin-top:6px">${x.ev.tagged.map(byId).filter(Boolean).map(m => `<span style="display:inline-flex;align-items:center;gap:4px;font-size:var(--fs-sm);color:var(--fy-text-secondary)"><img src="${esc(FY.face(m, 24))}" alt="" style="width:24px;height:24px;border-radius:50%;object-fit:cover">${esc(m.nickname)}</span>`).join('')}</span>` : ''}
        ${x.ev && x.ev.image_path ? `<a data-pic="${esc(x.ev.image_path)}" target="_blank" rel="noopener" style="display:block;margin-top:8px" aria-label="Open the picture for ${esc(x.text)}"></a>` : ''}</span>
        ${canEdit(x) ? `<button type="button" class="rowbtn" data-edit="${x.ev.id}">Edit</button><button type="button" class="rowbtn warn" data-del="${x.ev.id}">Delete</button>` : ''}</div>`).join('') || '<span style="font-size:var(--fs-sm);color:var(--fy-text-label)">Nothing on this day. Use Create event below.</span>'}</div>` : '';
    card.style.maxWidth = 'none';   // stacked: fills the page width; two columns: the grid track caps it at 360px (RAY, 24 Nov)
    card.innerHTML = `<div style="display:flex;align-items:center;gap:8px">
        <button type="button" class="btn btn-ghost cal-nav" data-nav="-1" aria-label="Previous month"><span aria-hidden="true" style="font-size:var(--fs-h3);line-height:1">&#8249;</span></button>
        <span class="t-module" style="flex:1;text-align:center">${first.toLocaleString('en-GB', { month: 'long', year: 'numeric' })}</span>
        <button type="button" class="btn btn-ghost cal-nav" data-nav="1" aria-label="Next month"><span aria-hidden="true" style="font-size:var(--fs-h3);line-height:1">&#8250;</span></button></div>
      <div class="cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(n => `<span class="cal-dow">${n}</span>`).join('')}${cells.join('')}</div>
      ${detail}
      <div class="cal-lg" style="display:flex;gap:14px;flex-wrap:wrap;font-size:var(--fs-xs);color:var(--fy-text-label)">${Object.entries(KIND).map(([k, v]) => `<span><i class="${v.icon} ${k}" style="margin-right:.3rem;font-size:1rem;vertical-align:-2px"></i>${v.label}</span>`).join('')}</div>`;
    // Pictures need a signed URL, so they arrive just after the text.
    card.querySelectorAll('[data-pic]').forEach(async a => {
      const u = await picUrl(a.dataset.pic); if (!u || !a.isConnected) { a.remove(); return; }
      a.href = u; const i = document.createElement('img'); i.className = 'cal-pic'; i.alt = ''; i.src = u; a.appendChild(i);
    });
  };

  // ---- Create / edit event (any member; their own only, admins any) ----
  const boxCss = card.getAttribute('style');
  const form = document.createElement('div'); form.id = 'cal-form-card'; form.setAttribute('style', boxCss); form.style.maxWidth = 'none';
  // Card and form share one two-column grid on wide screens (stacked when narrow).
  const wrap = document.createElement('div'); wrap.className = 'cal-cols-wrap';
  const cols = document.createElement('div'); cols.className = 'cal-cols'; wrap.appendChild(cols);
  card.before(wrap); cols.append(card, form);
  const drawForm = () => {
    const e = editing && mine.find(x => x.id === editing);
    form.innerHTML = `<span class="t-module">${e ? 'Edit event' : 'Create event'}</span>
      <form id="cal-form" autocomplete="off">
        <div class="field"><label for="ce-title">Title</label><input class="input" id="ce-title" required maxlength="80" placeholder="e.g. Friday poker night" value="${e ? esc(e.title) : ''}"></div>
        <div class="two"><div class="field"><label for="ce-date">From</label><input class="input" id="ce-date" type="date" required value="${e ? e.event_date : (picked || dayKey(now))}"></div>
          <div class="field"><label for="ce-end">To (optional)</label><input class="input" id="ce-end" type="date" value="${e && e.end_date ? e.end_date : ''}"></div></div>
        <div class="two"><div class="field"><label for="ce-time">Time (optional)</label><input class="input" id="ce-time" type="time" value="${e && e.event_time ? e.event_time.slice(0, 5) : ''}"></div>
          <div class="field"><label for="ce-icon">Icon</label><select class="input" id="ce-icon">${Object.entries(KIND).map(([k, v]) => `<option value="${k}" ${e && (KIND[e.icon] ? e.icon : 'other') === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></div></div>
        <div class="field" role="group" aria-labelledby="ce-tags-l"><span id="ce-tags-l" style="font-size:var(--fs-xs);color:var(--fy-text-label)">Tag members (their icon shows on the calendar)</span>
          <div class="cal-chips">${members.filter(m => m.user_id).sort((a, b) => a.nickname.localeCompare(b.nickname)).map(m => `<button type="button" class="cal-chip" data-tag="${m.id}" aria-pressed="${!!(e && (e.tagged || []).includes(m.id))}"><img src="${esc(FY.face(m, 28))}" alt="">${esc(m.nickname)}</button>`).join('')}</div></div>
        <div class="field" id="ce-picbox" hidden><span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Picture (optional, Other events only)</span>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><label class="btn btn-ghost" for="ce-pic" style="min-height:2.75rem;cursor:pointer;display:inline-flex;align-items:center;gap:8px"><span id="ce-piclabel">${e && e.image_path ? 'Change picture' : 'Add picture'}</span></label>
            <input type="file" id="ce-pic" accept="image/*" style="position:absolute;width:1px;height:1px;opacity:0">
            <button type="button" class="rowbtn warn" id="ce-picx" style="min-height:2.75rem" ${e && e.image_path ? '' : 'hidden'}>Remove</button></div>
          <img id="ce-picpv" class="cal-pic" alt="" hidden></div>
        <div class="field"><label for="ce-note">Note (optional)</label><input class="input" id="ce-note" maxlength="280" placeholder="Where, who, what to bring" value="${e && e.note ? esc(e.note) : ''}"></div>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn btn-primary" style="min-height:2.5rem">${e ? 'Save changes' : 'Add to the Calendar'}</button>${e ? '<button type="button" class="btn btn-ghost" id="ce-cancel" style="min-height:2.5rem">Cancel</button>' : ''}</div>
        <span style="font-size:var(--fs-xs);color:var(--fy-text-label)">Everyone in the yard sees it and gets a notice on their profile.</span>
      </form>`;
    const $ = s => form.querySelector(s);
    // To can't be before From; an empty To means one day.
    const syncEnd = () => { $('#ce-end').min = $('#ce-date').value; if ($('#ce-end').value && $('#ce-end').value < $('#ce-date').value) $('#ce-end').value = ''; };
    $('#ce-date').addEventListener('change', syncEnd); syncEnd();
    form.querySelectorAll('[data-tag]').forEach(b => b.addEventListener('click', () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true')));
    // Picture: only for Other. keep = the one already on the event; file = a new one, uploaded on save.
    let keep = e && e.image_path || null, file = null, pv = null;
    const showPic = async () => {
      const other = $('#ce-icon').value === 'other'; $('#ce-picbox').hidden = !other;
      $('#ce-picx').hidden = !(file || keep); $('#ce-piclabel').textContent = file || keep ? 'Change picture' : 'Add picture';
      const img = $('#ce-picpv'), src = file ? pv : keep ? await picUrl(keep) : null;
      if (src) img.src = src; img.hidden = !src;
    };
    $('#ce-icon').addEventListener('change', showPic);
    $('#ce-pic').addEventListener('change', ev => {
      const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
      if (!/^image\//.test(f.type)) return FY.toast('That is not a picture.');
      if (pv) URL.revokeObjectURL(pv); file = f; pv = URL.createObjectURL(f); showPic();
    });
    $('#ce-picx').addEventListener('click', () => { if (pv) URL.revokeObjectURL(pv); file = pv = keep = null; showPic(); });
    showPic();
    form.querySelector('#cal-form').addEventListener('submit', async ev => {
      ev.preventDefault();
      const args = { p_title: $('#ce-title').value, p_date: $('#ce-date').value, p_time: $('#ce-time').value || null, p_note: $('#ce-note').value || null, p_icon: $('#ce-icon').value };
      const end = $('#ce-end').value, tags = [...form.querySelectorAll('[data-tag][aria-pressed=true]')].map(b => b.dataset.tag);
      if (end && end < args.p_date) return FY.toast('The finish date is before the start date.');
      const btn = ev.submitter || ev.target.querySelector('button.btn-primary'); btn.disabled = true;
      const old = e && e.image_path || null; let path = args.p_icon === 'other' ? keep : null, fresh = null;
      try {
        if (args.p_icon === 'other' && file) {
          if (B.preview) throw new Error('Pictures can\'t be added while viewing as someone else.');
          fresh = `${B.me.id}/${crypto.randomUUID()}.jpg`;
          const { error } = await FY.sb.storage.from(EV_BUCKET).upload(fresh, await shrink(file), { contentType: 'image/jpeg', cacheControl: '3600' });
          if (error) throw new Error('The picture did not upload: ' + error.message);
          path = fresh;
        }
        // The extra arguments are sent only when used, so plain events also save before calendar-range-tags.sql has run.
        if (end || (e && e.end_date)) args.p_end = end || null;
        if (tags.length || (e && (e.tagged || []).length)) args.p_tags = tags;
        if (path || old) args.p_image = path;
        if (editing) await FY.rpc('cal_update', { p_id: editing, ...args }); else await FY.rpc('cal_create', args);
        if (old && old !== path) FY.sb.storage.from(EV_BUCKET).remove([old]).catch(() => {});   // tidy the replaced picture
        FY.toast(editing ? 'Event updated.' : 'Event added.');
        const [yy, mm] = args.p_date.split('-').map(Number); y = yy; mo = mm - 1; picked = args.p_date; editing = null;
        await load(); draw(); drawForm();
      } catch (er) { if (fresh) FY.sb.storage.from(EV_BUCKET).remove([fresh]).catch(() => {}); FY.toast(er.message); btn.disabled = false; }
    });
    const cancel = form.querySelector('#ce-cancel'); if (cancel) cancel.addEventListener('click', () => { editing = null; drawForm(); });
  };

  card.addEventListener('click', async ev => {
    const nav = ev.target.closest('[data-nav]'), day = ev.target.closest('[data-day]'), ed = ev.target.closest('[data-edit]'), del = ev.target.closest('[data-del]');
    if (nav) { mo += Number(nav.dataset.nav); if (mo < 0) { mo = 11; y--; } if (mo > 11) { mo = 0; y++; } picked = null; draw(); }
    else if (ed) { editing = ed.dataset.edit; drawForm(); form.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    else if (del) {
      if (!del.dataset.armed) { del.dataset.armed = '1'; del.textContent = 'Tap again to delete'; setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = 'Delete'; } }, 4000); return; }
      del.disabled = true;
      const gone = mine.find(x => x.id === del.dataset.del);
      try { await FY.rpc('cal_delete', { p_id: del.dataset.del }); if (gone && gone.image_path) FY.sb.storage.from(EV_BUCKET).remove([gone.image_path]).catch(() => {}); FY.toast('Event deleted.'); if (editing === del.dataset.del) editing = null; await load(); draw(); drawForm(); }
      catch (er) { FY.toast(er.message); del.disabled = false; }
    }
    else if (day) { picked = picked === day.dataset.day ? null : day.dataset.day; draw(); if (!editing) { const dt = form.querySelector('#ce-date'); if (dt && picked) dt.value = picked; } }
  });
  draw(); drawForm();
};
