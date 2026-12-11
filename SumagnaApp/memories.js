'use strict';
/* Club memories: albums of team photos (club history), each with a date, a story and the players in it. */

const albumKeyOf = (g) => g.albumId || 'name:' + (g.album || 'Team photos');
const canEditAlbum = (key) => { const a = R.get(key); return canPeopleEdit() && (!a || ['admin', 'td'].includes(role()) || (CLOUD ? a.byId === Auth.user?.id : true)); };
const photoNewest = (a, b) => (b.takenOn || '').localeCompare(a.takenOn || '') || (b.createdAt || '').localeCompare(a.createdAt || '');
const clubPhotos = () => R.all('gphoto').filter((g) => !g.personId);
const albumPhotos = (key) => clubPhotos().filter((g) => albumKeyOf(g) === key).sort(photoNewest);
const albumName = (key) => (key.startsWith('name:') ? key.slice(5) : R.get(key)?.name) || 'Club photos';
// every album: saved albums, plus any photos added before albums had their own details
function allAlbums() {
  const out = R.all('album').map((a) => ({ key: a.id, a, name: a.name || 'Untitled album', date: a.date || (a.createdAt || '').slice(0, 10) }));
  const legacy = new Set(clubPhotos().filter((g) => !g.albumId).map(albumKeyOf));
  legacy.forEach((key) => { const ph = albumPhotos(key); out.push({ key, a: null, name: albumName(key), date: (ph[ph.length - 1]?.takenOn || '') }); });
  for (const x of out) { x.photos = albumPhotos(x.key); x.cover = x.photos.find((g) => g.id === x.a?.cover) || x.photos[0]; }
  return out.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}
const coverImg = (x) => (x.cover ? `<img src="${x.cover.thumb || x.cover.img || ''}" alt="" loading="lazy">` : `<span class="album-empty">${icon('camera')}</span>`);
function albumCard(x) {
  return `<button class="album" data-act="memory-open" data-key="${esc(x.key)}"><span class="album-cover one">${coverImg(x)}</span>
    <b>${esc(x.name)}</b><span class="muted small">${x.date ? fmtDate(x.date, true) + ' · ' : ''}${x.photos.length} photo${x.photos.length === 1 ? '' : 's'}</span></button>`;
}

/* ---------------- pages ---------------- */
function viewMemories() {
  if (ui.memory) return viewAlbum(ui.memory);
  const list = allAlbums(), byYear = new Map();
  list.forEach((x) => { const y = (x.date || '').slice(0, 4) || 'Undated'; if (!byYear.has(y)) byYear.set(y, []); byYear.get(y).push(x); });
  const total = list.reduce((n, x) => n + x.photos.length, 0);
  return `<button class="link back" data-act="memories-back">‹ Back</button>
    <div class="page-h"><div><h2>Club memories</h2><p class="muted small" style="margin:.2rem 0 0">${list.length ? `${list.length} album${list.length === 1 ? '' : 's'} · ${total} photo${total === 1 ? '' : 's'}` : 'Team photos, trophies, trips and special days: the club’s history in pictures.'}</p></div><span class="grow"></span>
      ${canPeopleEdit() ? `<button class="btn primary" data-act="album-new">+ New album</button>` : ''}</div>
    ${list.length ? [...byYear.entries()].map(([y, xs]) => `<section class="year-block"><h3 class="year-h"><span>${esc(y)}</span></h3><div class="albums">${xs.map(albumCard).join('')}</div></section>`).join('')
      : `<p class="empty">${canPeopleEdit() ? 'No albums yet. Tap “+ New album” for your first one, e.g. “U15 Cup final v Kotoko Babies”.' : 'No albums yet.'}</p>`}`;
}
function viewAlbum(key) {
  const a = R.get(key), photos = albumPhotos(key), edit = canEditAlbum(key), add = canPeopleEdit();
  if (!a && !photos.length) { ui.memory = null; return viewMemories(); }
  const date = a?.date || photos[photos.length - 1]?.takenOn || '';
  return `<button class="link back" data-act="memory-close">‹ All memories</button>
    <section class="panel album-head"><div class="panel-h"><div><h2 style="margin:0">${esc(albumName(key))}</h2><p class="muted small" style="margin:.2rem 0 0">${date ? fmtDate(date, true) + ' · ' : ''}${photos.length} photo${photos.length === 1 ? '' : 's'}${a?.byName ? ' · added by ' + esc(a.byName) : ''}</p></div>
      <div class="actions" style="margin:0">${edit ? `<button class="btn small" data-act="album-edit" data-key="${esc(key)}">${icon('edit')} Edit</button>` : ''}</div></div>
      ${a?.story ? `<p class="album-story">${esc(a.story)}</p>` : edit ? '<p class="muted small">Add the story of this day with Edit: who played, the result, what made it special.</p>' : ''}
      ${a?.players?.length ? `<div class="tag-row">${a.players.map((id) => { const p = person(id); return p ? `<button class="tag" data-act="open-person" data-id="${esc(id)}">${avatar(p, 'av-xs')}${esc(p.name)}</button>` : ''; }).join('')}</div>` : ''}
      ${add ? `<div class="actions"><label class="btn primary file-btn">${icon('camera')} Add photos<input type="file" accept="image/*" multiple data-change="memory-files" data-key="${esc(key)}" hidden></label></div>` : ''}</section>
    ${photos.length ? `<div class="gal">${photos.map((g) => `<button class="gal-i" data-act="gallery-open" data-id="${esc(g.id)}" aria-label="Open photo${g.caption ? ': ' + esc(g.caption) : ''}"><img src="${g.thumb || g.img || ''}" alt="" loading="lazy"></button>`).join('')}</div>` : '<p class="empty">No photos in this album yet.</p>'}
    ${edit && a ? `<div class="actions" style="margin-top:1rem"><span class="grow"></span><button class="btn small danger" data-act="album-delete" data-key="${esc(key)}">${icon('trash')} Delete album</button></div>` : ''}`;
}
// on a player's profile: albums they are tagged in
function memoriesForPerson(p) {
  const xs = allAlbums().filter((x) => x.a?.players?.includes(p.id));
  if (!xs.length) return '';
  return `<section class="panel"><div class="panel-h"><h3>Club memories (${xs.length})</h3></div><div class="albums small-albums">${xs.slice(0, 6).map(albumCard).join('')}</div></section>`;
}
// Home: the latest album
function memoriesHomeCard() {
  const xs = allAlbums();
  if (!xs.length && !canPeopleEdit()) return '';
  const x = xs[0];
  return `<section class="panel mem-card"><div class="panel-h"><h3>Club memories</h3><button class="link" data-act="memories-open">Open ›</button></div>
    ${x ? `<button class="mem-latest" data-act="memory-open" data-key="${esc(x.key)}"><span class="album-cover one">${coverImg(x)}</span><span><b>${esc(x.name)}</b><span class="muted small">${x.date ? fmtDate(x.date, true) + ' · ' : ''}${x.photos.length} photos · ${xs.length} album${xs.length === 1 ? '' : 's'} in all</span></span></button>`
      : '<p class="muted small">Keep the club’s history in one place: team photos, trophies, trips. <button class="link" data-act="memories-open">Start the first album</button></p>'}</section>`;
}

/* ---------------- forms ---------------- */
function albumModal(key) {
  const a = key ? R.get(key) : null, legacy = key && !a ? albumName(key) : '';
  openModal(`<h2>${a ? 'Edit album' : 'New album'}</h2>
    <form data-form="album" data-key="${esc(key || '')}">
      <label>Name<input name="name" maxlength="120" required value="${esc(a?.name || legacy)}"></label>
      <label>Date<input type="date" name="date" value="${esc(a?.date || todayISO())}"></label>
      <label>The story <span class="opt">(optional)</span><textarea name="story" rows="4" maxlength="4000">${esc(a?.story || '')}</textarea></label>
      ${playerPicker('players', 'Players in this album', a?.players || [], 'Tag the players. The album then shows on their profiles.')}
      <div class="actions"><span class="grow"></span><button type="button" class="btn" data-act="modal-close">Cancel</button><button class="btn primary">${a ? 'Save' : 'Create album'}</button></div></form>`, 'wide');
}
async function addAlbumPhotos(key, files) {
  if (!canPeopleEdit() || !files.length) return;
  let ok = 0, bad = 0;
  toast(`Adding ${files.length} photo${files.length === 1 ? '' : 's'}…`);
  const albumId = key.startsWith('name:') ? '' : key, album = albumName(key);
  for (const file of files) {
    try {
      const full = await shrinkPhoto(file, 1600, 0.82);
      let thumb = await readPhoto(file, 320, 0.72);
      if (thumb.length > 78000) thumb = await readPhoto(file, 240, 0.6);
      const id = uid(), path = `team/${id.replace(/[^A-Za-z0-9_-]/g, '')}.jpg`;
      const taken = file.lastModified ? new Date(file.lastModified).toISOString().slice(0, 10) : todayISO();
      const rec = { id: 'g-' + id, personId: '', albumId, album, path, thumb, caption: '', takenOn: taken > todayISO() ? todayISO() : taken, createdAt: nowISO(), byId: Auth.user?.id || '', byName: me().name || '' };
      if (CLOUD) await Gallery.queue(path, full); else rec.img = full;
      await R.save('gphoto', rec); ok++;
    } catch (e) { console.warn(e); bad++; }
  }
  render();
  toast(`${ok} photo${ok === 1 ? '' : 's'} added${bad ? ` · ${bad} could not be read` : ''}${CLOUD && !navigator.onLine ? ' · they upload when you are back online' : ''}`);
  Sync.soon(300);
}
Object.assign(ACTIONS, {
  'memories-open': () => { ui.memBack = ui.view; ui.view = 'memories'; ui.memory = null; ui.personId = null; render(); toTop(); },
  'memories-back': () => { ui.view = ui.memBack && ui.memBack !== 'memories' ? ui.memBack : 'home'; render(); toTop(); },
  'memory-open': (el) => { if (ui.view !== 'memories') ui.memBack = ui.view; ui.view = 'memories'; ui.memory = el.dataset.key; ui.personId = null; render(); toTop(); },
  'memory-close': () => { ui.memory = null; render(); toTop(); },
  'album-new': () => albumModal(null),
  'album-edit': (el) => albumModal(el.dataset.key),
  'album-delete': async (el) => {
    const key = el.dataset.key, a = R.get(key), photos = albumPhotos(key);
    if (!a || !canEditAlbum(key)) return;
    const others = CLOUD && !['admin', 'td'].includes(role()) ? photos.filter((g) => g.byId !== Auth.user?.id) : [];
    if (others.length) return toast(`This album has ${others.length} photo${others.length === 1 ? '' : 's'} added by someone else. Ask the admin or club director to delete it.`);
    if (!confirm(`Delete “${a.name}” and its ${photos.length} photo${photos.length === 1 ? '' : 's'}? This cannot be undone.`)) return;
    for (const g of photos) { await R.remove(g.id); await Gallery.removeFile(g.path); }
    await R.remove(key); ui.memory = null; render(); toTop(); toast('Album deleted');
  },
  'album-cover': async (el) => {
    const g = R.get(el.dataset.id), a = g && R.get(albumKeyOf(g)); if (!a || !canEditAlbum(a.id)) return;
    await R.save('album', Object.assign(a, { cover: g.id })); closeModal(); render(); toast('Album cover changed');
  },
});
Object.assign(CHANGES, {
  'memory-files': (el) => { const files = [...(el.files || [])].filter((x) => /^image\//.test(x.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(x.name)); el.value = ''; addAlbumPhotos(el.dataset.key, files); },
});
Object.assign(FORMS, {
  async album(f, fd) {
    if (!canPeopleEdit()) return;
    const key = f.dataset.key, old = key ? R.get(key) : null;
    if (old && !canEditAlbum(key)) return toast('Only the person who made this album, the club director or the admin can change it');
    const name = (fd.get('name') || '').trim(); if (!name) return toast('Give the album a name');
    const data = { name, date: isDate(fd.get('date')) ? fd.get('date') : '', story: (fd.get('story') || '').trim(), players: fd.getAll('players') };
    let rec;
    if (old) rec = Object.assign(old, data);
    else {
      rec = Object.assign(data, { id: 'al-' + uid(), cover: '', createdAt: nowISO(), byId: Auth.user?.id || '', byName: me().name || '' });
      // an older album made only from photos: give its photos the new album
      if (key && key.startsWith('name:')) { const ph = albumPhotos(key).map((g) => Object.assign(g, { albumId: rec.id, album: name })); if (ph.length) await R.saveMany('gphoto', ph); }
    }
    await R.save('album', rec);
    closeModal(); ui.view = 'memories'; ui.memory = rec.id; render(); toTop();
    toast(old ? 'Album saved' : 'Album created. Now add the photos.');
  },
});
