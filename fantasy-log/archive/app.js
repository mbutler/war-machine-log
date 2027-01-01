const CATEGORY_COLORS = {
  road: '#4ade80',
  town: '#60a5fa',
  dungeon: '#f472b6',
  faction: '#c084fc',
  system: '#94a3b8',
  war: '#ef4444',
  trade: '#fbbf24',
  naval: '#22d3ee',
  ecology: '#a3e635',
  character: '#fb923c',
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const state = {
  world: null,
  allEvents: [],
  filtered: [],
  pageEvents: [],
  yearStats: null,
  limit: 50,
  page: 1,
  order: 'newest',
  entity: '',
  view: 'chronicle',
  category: '',
  month: '',
  location: '',
  injuredOnly: false,
  discoverOnly: false,
};

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return 'th';
  switch (n % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}

function formatWorldDate(iso) {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  const month = MONTHS[dt.getUTCMonth()];
  const day = dt.getUTCDate();
  const year = dt.getUTCFullYear();
  const hh = String(dt.getUTCHours()).padStart(2, '0');
  const mm = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${month} ${day}${ordinal(day)}, ${year} ${hh}:${mm}`;
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseJsonl(text) {
  const events = [];
  const seen = new Set();
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let decoded;
    try {
      decoded = JSON.parse(line);
    } catch {
      continue;
    }
    const eventId = decoded.id ?? null;
    if (eventId) {
      if (seen.has(eventId)) continue;
      seen.add(eventId);
    }
    events.push(decoded);
  }
  return events;
}

function eventTime(event) {
  return event.worldTime || event.realTime || '';
}

function matchesEntity(event, filterLower) {
  for (const actor of event.actors || []) {
    if (String(actor).toLowerCase().includes(filterLower)) return true;
  }
  if (String(event.location || '').toLowerCase().includes(filterLower)) return true;
  if (String(event.summary || '').toLowerCase().includes(filterLower)) return true;
  if (String(event.details || '').toLowerCase().includes(filterLower)) return true;
  return false;
}

function isDiscovery(event) {
  return /\bdiscovers\b/i.test(event.summary || '');
}

function eventMonth(event) {
  return String(event.worldTime || '').slice(0, 7);
}

function hasActiveFilters() {
  return Boolean(state.entity || state.category || state.month || state.location || state.injuredOnly || state.discoverOnly);
}

function filterSummary() {
  const parts = [];
  if (state.entity) parts.push(`“${state.entity}”`);
  if (state.category) parts.push(state.category);
  if (state.month) parts.push(MONTHS[Number(state.month.slice(5, 7)) - 1]);
  if (state.location) parts.push(state.location);
  if (state.injuredOnly) parts.push('injured');
  if (state.discoverOnly) parts.push('discoveries');
  return parts.join(' · ');
}

function getNPCByName(world, name) {
  if (!world || !world.npcs) return null;
  return world.npcs.find((npc) => npc.name === name) || null;
}

function getRelationshipsBetween(world, actors) {
  if (!world || actors.length < 2) return [];
  const rels = [];
  for (const actorName of actors) {
    const npc = getNPCByName(world, actorName);
    const relationships = npc?.depth?.relationships;
    if (!relationships) continue;
    for (const rel of relationships) {
      const targetName = rel.targetName || '';
      if (actors.includes(targetName)) {
        const type = rel.type || 'knows';
        const history = rel.history || '';
        if (history) rels.push(`${actorName} → ${targetName} (${type}): "${history}"`);
      }
    }
  }
  return rels;
}

function getStoryGlimpse(world, actors, location) {
  if (!world || !world.storyThreads?.length) return '';
  const activeStories = world.storyThreads.filter((s) => !(s.resolved ?? false));
  if (!activeStories.length) return '';

  const relevantStories = [];
  for (const story of activeStories) {
    let matches = false;
    if (location && (story.location || '') === location) matches = true;
    if (actors.length && story.actors?.length) {
      if (actors.some((a) => story.actors.includes(a))) matches = true;
    }
    if (matches) relevantStories.push(story);
  }

  let storiesToUse = relevantStories;
  if (!storiesToUse.length) {
    const ranked = [...activeStories].sort((a, b) => (b.tension ?? 0) - (a.tension ?? 0));
    const topStory = ranked[0];
    if (topStory && (topStory.tension ?? 0) >= 2) storiesToUse = [topStory];
  }
  if (!storiesToUse.length) return '';

  storiesToUse = [...storiesToUse].sort((a, b) => (b.tension ?? 0) - (a.tension ?? 0));
  const story = storiesToUse[0];
  const type = story.type || 'story';
  const phase = story.phase || 'unfolding';
  const tension = story.tension ?? 0;
  const context = story.context || {};
  const title = story.title || null;
  const storyLocation = story.location || null;
  const storyActors = story.actors || [];
  const typeName = type.charAt(0).toUpperCase() + type.slice(1);
  const motivations = context.motivations || {};
  const themes = context.themes || [];
  const actorRelationships = context.actorRelationships || [];
  const parts = [];

  if (phase === 'climax' && tension >= 8) parts.push('reaches its breaking point');
  else if (phase === 'climax') parts.push('approaches its climax');
  else if (phase === 'rising' && tension >= 7) parts.push('builds toward confrontation');
  else if (tension >= 7) parts.push('high-stakes escalation');
  else if (phase === 'rising' && tension >= 4) parts.push('gains momentum');
  else if (phase === 'inciting' && tension >= 3) parts.push('begins to unfold');
  else if (phase === 'inciting') parts.push('begins');
  else if (tension >= 2) parts.push('develops');

  const motParts = [];
  let count = 0;
  for (const motivation of Object.values(motivations)) {
    if (count >= 2) break;
    if (typeof motivation === 'string' && motivation.length < 50) {
      motParts.push(motivation.replace(/^motivated by\s+/i, '').toLowerCase());
      count += 1;
    }
  }
  if (motParts.length) parts.push('driven by ' + motParts.join(' and '));

  if (themes.length && parts.length < 4) {
    const themeStr = themes.slice(0, 2).join(', ');
    if (themeStr.length < 40) parts.push('themes: ' + themeStr.toLowerCase());
  }

  if (actorRelationships.length && parts.length < 4) {
    const rel = actorRelationships[0];
    const rich = String(rel).match(/\((\w+)\):\s*"([^"]+)"/);
    const simple = String(rel).match(/\((\w+)\):/);
    if (rich) {
      parts.push(rich[2].length < 45 ? `${rich[1]}: ${rich[2].toLowerCase()}` : `${rich[1]} involved`);
    } else if (simple) {
      parts.push(`${simple[1]}s involved`);
    }
  }

  const hasContext = Object.keys(motivations).length || themes.length || actorRelationships.length;
  if (parts.length) {
    let baseText;
    if (title && title.length < 50 && !hasContext) baseText = `"${title}"`;
    else {
      baseText = `A ${typeName}`;
      if (parts.length) baseText += ' ' + parts[0];
    }

    const additionalParts = [];
    if (title && title.length < 50 && !hasContext) {
      if (storyLocation) additionalParts.push('near ' + storyLocation);
      if (storyActors.length && additionalParts.length < 2) {
        if (storyActors.length <= 2) additionalParts.push('involves ' + storyActors.slice(0, 2).join(' and '));
        else if (storyActors.length <= 3) additionalParts.push('involves ' + storyActors.slice(0, 3).join(', '));
        else additionalParts.push(`involves ${storyActors.length} characters`);
      }
      if (parts.length > 1) additionalParts.push(...parts.slice(1));
    } else {
      if (parts.length > 1) additionalParts.push(...parts.slice(1));
      if (!hasContext) {
        if (storyLocation && additionalParts.length < 3) additionalParts.push('near ' + storyLocation);
        if (storyActors.length && additionalParts.length < 3) {
          if (storyActors.length <= 2) additionalParts.push('involves ' + storyActors.slice(0, 2).join(' and '));
          else if (storyActors.length <= 3) additionalParts.push('involves ' + storyActors.slice(0, 3).join(', '));
        }
      }
    }

    if (additionalParts.length === 1) return `${baseText} · ${additionalParts[0]}`;
    if (additionalParts.length === 2) return `${baseText} · ${additionalParts.join(', ')}`;
    if (additionalParts.length > 2) {
      const last = additionalParts[additionalParts.length - 1];
      return `${baseText} · ${additionalParts.slice(0, -1).join(', ')} and ${last}`;
    }
    return baseText;
  }

  const fallbackParts = [];
  if (title && title.length < 50) fallbackParts.push(`"${title}"`);
  if (storyLocation) fallbackParts.push('near ' + storyLocation);
  if (storyActors.length) {
    fallbackParts.push(
      storyActors.length <= 3
        ? 'involves ' + storyActors.slice(0, 3).join(', ')
        : `involves ${storyActors.length} characters`
    );
  }
  if (tension >= 7) fallbackParts.push('high tension');
  else if (phase === 'climax') fallbackParts.push('approaching climax');
  else if (phase === 'rising') fallbackParts.push('building');
  if (fallbackParts.length) return `A ${typeName} ${fallbackParts.join('; ')}`;

  if (storiesToUse.length >= 2) {
    const types = [...new Set(storiesToUse.slice(0, 2).map((s) => s.type || 'story'))];
    if (types.length >= 2) {
      return types.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).join(' and ') + ' converge';
    }
  }
  return `A ${typeName} unfolds`;
}

function ucfirst(text) {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function getMotivationGlimpse(world, actors) {
  if (!actors.length || actors.length < 2) return '';
  const relationships = getRelationshipsBetween(world, actors);
  let hasSecret = false;
  let secretMotivation = null;
  for (const actor of actors) {
    const npc = getNPCByName(world, actor);
    if (npc?.depth?.secretMotivation) {
      hasSecret = true;
      secretMotivation = npc.depth.secretMotivation;
      break;
    }
  }

  const backgrounds = [];
  const motivations = [];
  for (const actor of actors) {
    const npc = getNPCByName(world, actor);
    if (!npc) continue;
    const depth = npc.depth || {};
    if (depth.background) backgrounds.push(String(depth.background).replace(/-/g, ' '));
    if (depth.motivation) motivations.push(depth.motivation);
  }

  const parts = [];
  if (hasSecret && secretMotivation) parts.push('hidden agenda: ' + String(secretMotivation).toLowerCase());

  if (!relationships.length) {
    if (backgrounds.length) parts.push(backgrounds[0].replace(/-/g, ' ') + ' background');
    if (motivations.length && parts.length < 2) parts.push('driven by ' + String(motivations[0]).toLowerCase());
    return parts.length ? ucfirst(parts.join('; ')) : '';
  }

  const relTypes = [];
  const relHistories = [];
  for (const rel of relationships) {
    const rich = rel.match(/\((\w+)\):\s*"([^"]+)"/);
    const simple = rel.match(/\((\w+)\):/);
    if (rich) {
      relTypes.push(rich[1]);
      relHistories.push(rich[2]);
    } else if (simple) {
      relTypes.push(simple[1]);
    }
  }

  const loyalties = [];
  for (const actor of actors) {
    const npc = getNPCByName(world, actor);
    if (npc?.loyalty) loyalties.push(npc.loyalty);
  }
  const uniqueLoyalties = [...new Set(loyalties)];

  let historyText = '';
  if (relHistories.length && relHistories[0].length < 50) {
    historyText = ': ' + relHistories[0].toLowerCase();
  }

  const enemyTypes = relTypes.filter((t) => ['enemy', 'rival', 'betrayer', 'betrayed'].includes(t));
  const friendlyTypes = relTypes.filter((t) => ['ally', 'lover', 'mentor', 'student', 'kin'].includes(t));
  const conflictTypes = relTypes.filter((t) => ['debtor', 'creditor'].includes(t));

  if (enemyTypes.length && friendlyTypes.length) {
    parts.push('old enemies and allies forced together' + historyText);
  } else if (enemyTypes.length) {
    const enemyType = enemyTypes[0];
    const typeName = enemyType === 'rival' ? 'rivals' : (enemyType === 'betrayer' || enemyType === 'betrayed' ? 'former friends' : 'enemies');
    parts.push(`old ${typeName} cross paths` + historyText);
  } else if (relTypes.includes('betrayer') || relTypes.includes('betrayed')) {
    parts.push('betrayed friendship haunts this' + historyText);
  } else if (friendlyTypes.length) {
    parts.push(uniqueLoyalties.length > 1 ? 'allies divided by conflicting loyalties' : 'old bonds bind them' + historyText);
  } else if (conflictTypes.length) {
    parts.push('past debts come due' + historyText);
  }

  if (backgrounds.length && parts.length < 2) parts.push(backgrounds[0].replace(/-/g, ' ') + ' background');
  if (motivations.length && parts.length < 2) parts.push('driven by ' + String(motivations[0]).toLowerCase());
  if (parts.length) return ucfirst(parts.join('; '));
  if (uniqueLoyalties.length > 1) return 'Competing loyalties create tension';
  return 'Personal histories intertwine';
}

function getFutureGlimpse(world) {
  const activeStories = (world?.storyThreads || []).filter((s) => !(s.resolved ?? false));
  if (activeStories.length) {
    const interesting = activeStories
      .filter((s) => (s.tension ?? 0) >= 8 || (s.phase || 'unfolding') === 'climax')
      .sort((a, b) => (b.tension ?? 0) - (a.tension ?? 0))
      .slice(0, 2);
    const parts = [];
    for (const story of interesting) {
      const typeName = ucfirst(story.type || 'story');
      const phase = story.phase || 'unfolding';
      const tension = story.tension ?? 0;
      if (phase === 'climax' && tension >= 8) parts.push(`a ${typeName} reaches its breaking point`);
      else if (phase === 'climax') parts.push(`a ${typeName} approaches its climax`);
      else if (tension >= 8) parts.push(`a high-stakes ${typeName} escalates`);
    }
    if (parts.length === 1) return ucfirst(parts[0]) + ' elsewhere';
    if (parts.length > 1) return ucfirst(parts.join(' and ')) + ' elsewhere';
  }

  const travelingParties = (world?.parties || []).filter((p) => (p.status || '') === 'travel').length;
  const activeArmies = (world?.armies || []).filter((a) => (a.status || 'idle') !== 'defeated').length;
  if (travelingParties >= 10 && activeArmies >= 3) {
    return `${travelingParties} travelers and ${activeArmies} armies move across the land`;
  }
  return '';
}

function getCharacterGlimpse(world, actors) {
  if (!actors.length) return '';
  const actorCount = actors.length;
  const npcs = world?.npcs || [];
  const totalNPCs = npcs.length;
  const deepNPCs = npcs.filter((npc) => npc.depth && Object.keys(npc.depth).length).length;
  let totalRelationships = 0;
  for (const npc of npcs) {
    if (npc.depth?.relationships) totalRelationships += npc.depth.relationships.length;
  }
  if (actorCount >= 4) return `${actorCount} characters bring their histories together`;
  if (actorCount === 3) return 'Three individuals with layered backstories';
  if (actorCount === 2) return `Two characters shaped by ${totalRelationships} total relationships`;
  if (deepNPCs > totalNPCs * 0.7) return `World of ${totalNPCs} richly detailed characters`;
  if (totalRelationships > 30) return `${totalRelationships} relationship threads weave through lives`;
  return `${deepNPCs} characters carry depth beyond their roles`;
}

function glimpseFor(event) {
  const actors = event.actors || [];
  const location = event.location || '';
  const glimpses = [];
  const storyGlimpse = getStoryGlimpse(state.world, actors, location);
  if (storyGlimpse) glimpses.push(storyGlimpse);
  const motivationGlimpse = getMotivationGlimpse(state.world, actors);
  if (motivationGlimpse) glimpses.push(motivationGlimpse);
  const futureGlimpse = getFutureGlimpse(state.world);
  if (futureGlimpse) glimpses.push(futureGlimpse);
  const characterGlimpse = getCharacterGlimpse(state.world, actors);
  if (characterGlimpse) glimpses.push(characterGlimpse);
  return glimpses.length ? '💫 ' + glimpses.join(' · ') : '';
}

function readParams() {
  const params = new URLSearchParams(window.location.search);
  const limit = Number(params.get('limit') || 50);
  state.limit = [20, 50, 100, 200, 500].includes(limit) ? limit : 50;
  state.page = Math.max(1, Number(params.get('page') || 1) || 1);
  state.order = params.get('order') === 'oldest' ? 'oldest' : 'newest';
  state.entity = (params.get('entity') || '').trim();
  state.view = params.get('view') === 'year' ? 'year' : 'chronicle';
  state.category = (params.get('category') || '').trim();
  state.month = /^\d{4}-\d{2}$/.test(params.get('month') || '') ? params.get('month') : '';
  state.location = (params.get('location') || '').trim();
  state.injuredOnly = params.get('injured') === '1';
  state.discoverOnly = params.get('discovers') === '1';
}

function writeParams() {
  const params = new URLSearchParams();
  if (state.view !== 'chronicle') params.set('view', state.view);
  if (state.limit !== 50) params.set('limit', String(state.limit));
  if (state.page !== 1) params.set('page', String(state.page));
  if (state.order !== 'newest') params.set('order', state.order);
  if (state.entity) params.set('entity', state.entity);
  if (state.category) params.set('category', state.category);
  if (state.month) params.set('month', state.month);
  if (state.location) params.set('location', state.location);
  if (state.injuredOnly) params.set('injured', '1');
  if (state.discoverOnly) params.set('discovers', '1');
  const query = params.toString();
  const next = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  window.history.replaceState(null, '', next);
}

function applyFilters() {
  let events = state.allEvents.map((event, index) => ({ event, index }));
  events.sort((a, b) => {
    const cmp = eventTime(a.event).localeCompare(eventTime(b.event));
    if (cmp !== 0) return state.order === 'oldest' ? cmp : -cmp;
    return state.order === 'oldest' ? a.index - b.index : b.index - a.index;
  });
  events = events.map((item) => item.event);
  if (state.entity) {
    const filterLower = state.entity.toLowerCase();
    events = events.filter((event) => matchesEntity(event, filterLower));
  }
  if (state.category) events = events.filter((event) => event.category === state.category);
  if (state.month) events = events.filter((event) => eventMonth(event) === state.month);
  if (state.location) events = events.filter((event) => event.location === state.location);
  if (state.injuredOnly) events = events.filter((event) => event.injured === true);
  if (state.discoverOnly) events = events.filter((event) => isDiscovery(event));
  state.filtered = events;
  const totalPages = Math.max(1, Math.ceil(events.length / state.limit));
  state.page = Math.min(state.page, totalPages);
  const offset = (state.page - 1) * state.limit;
  state.pageEvents = events.slice(offset, offset + state.limit);
}

function renderMeta() {
  const world = state.world;
  if (!world) return;
  document.getElementById('archetype').textContent = world.archetype || 'Unknown';
  document.getElementById('settlementCount').textContent = `${(world.settlements || []).length} settlements`;
  document.getElementById('partyCount').textContent = `${(world.parties || []).length} parties`;
  document.getElementById('seedLabel').textContent = `Seed: ${world.seed || '?'}`;
}

function renderEvents() {
  const root = document.getElementById('events');
  if (!state.pageEvents.length) {
    root.innerHTML = `
      <div class="event">
        <div class="event-meta">
          <div class="time">—</div>
          <div class="category">system</div>
        </div>
        <div class="content">
          <div class="summary">${hasActiveFilters() ? 'No events match that filter.' : 'No events in this archive.'}</div>
        </div>
      </div>`;
    return;
  }

  root.innerHTML = state.pageEvents.map((event) => {
    const cat = event.category || 'system';
    const color = CATEGORY_COLORS[cat] || '#94a3b8';
    const tooltip = glimpseFor(event);
    const location = event.location
      ? `<a href="#" class="location location-link" data-location="${escapeHtml(event.location)}">${escapeHtml(event.location)}</a>: `
      : '';
    const details = event.details ? `<div class="details">${escapeHtml(event.details)}</div>` : '';
    const actors = event.actors?.length
      ? `<div class="actors">${event.actors.map((actor) => `<a href="#" class="actor-link" data-actor="${escapeHtml(actor)}">${escapeHtml(actor)}</a>`).join(', ')}</div>`
      : '';
    return `
      <div class="event">
        <div class="event-meta">
          <div class="time" title="${escapeHtml(event.worldTime || '')}">${escapeHtml(formatWorldDate(event.worldTime || ''))}</div>
          <div class="category" style="color: ${color}">${escapeHtml(cat)}</div>
        </div>
        <div class="content">
          <div class="summary${tooltip ? ' has-tooltip' : ''}"${tooltip ? ` data-tooltip="${escapeHtml(tooltip)}"` : ''}>
            ${location}${escapeHtml(event.summary || '')}
          </div>
          ${details}
          ${actors}
        </div>
      </div>`;
  }).join('');
  bindTooltips();
}

function renderPagination() {
  const totalEvents = state.filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalEvents / state.limit));
  const showing = document.getElementById('showingLabel');
  showing.textContent = totalPages > 1
    ? `Showing ${state.pageEvents.length} of ${totalEvents} events (page ${state.page} of ${totalPages}) · 2026 archive`
    : `Showing ${state.pageEvents.length} of ${totalEvents} events · 2026 archive`;

  const nav = document.getElementById('pagination');
  if (totalPages <= 1) {
    nav.hidden = true;
    nav.innerHTML = '';
    return;
  }
  nav.hidden = false;
  const parts = [];
  const link = (page, label, disabled) => disabled
    ? `<span class="pagination-disabled">${label}</span>`
    : `<a href="#" class="pagination-link" data-page="${page}">${label}</a>`;
  parts.push(link(1, '« First', state.page <= 1));
  parts.push(link(state.page - 1, '‹ Prev', state.page <= 1));
  const startPage = Math.max(1, state.page - 3);
  const endPage = Math.min(totalPages, state.page + 3);
  if (startPage > 1) parts.push('<span class="pagination-ellipsis">...</span>');
  for (let i = startPage; i <= endPage; i += 1) {
    parts.push(i === state.page
      ? `<span class="pagination-current">${i}</span>`
      : `<a href="#" class="pagination-link" data-page="${i}">${i}</a>`);
  }
  if (endPage < totalPages) parts.push('<span class="pagination-ellipsis">...</span>');
  parts.push(link(state.page + 1, 'Next ›', state.page >= totalPages));
  parts.push(link(totalPages, 'Last »', state.page >= totalPages));
  nav.innerHTML = parts.join('');
}

function renderFilter() {
  const box = document.getElementById('filterActive');
  const clear = document.getElementById('clearFilter');
  const input = document.getElementById('entitySearch');
  input.value = state.entity;
  document.getElementById('categoryFilter').value = state.category;
  document.getElementById('monthFilter').value = state.month;
  document.getElementById('locationFilter').value = state.location;
  document.getElementById('injuredFilter').checked = state.injuredOnly;
  document.getElementById('discoverFilter').checked = state.discoverOnly;
  if (hasActiveFilters()) {
    box.hidden = false;
    clear.hidden = !state.entity;
    document.getElementById('filterTerm').textContent = filterSummary();
    const n = state.filtered.length;
    document.getElementById('filterCount').textContent = `${n} result${n === 1 ? '' : 's'}`;
  } else {
    box.hidden = true;
    clear.hidden = true;
  }
}

function renderViewChrome() {
  const year = state.view === 'year';
  document.getElementById('events').hidden = year;
  document.getElementById('yearView').hidden = !year;
  document.getElementById('filterBar').hidden = year;
  document.getElementById('filterActive').hidden = year || !hasActiveFilters();
  document.getElementById('chronicleControls').hidden = year;
  document.getElementById('pagination').hidden = year || document.getElementById('pagination').hidden;
  document.getElementById('viewChronicle').classList.toggle('active', !year);
  document.getElementById('viewYear').classList.toggle('active', year);
}

function render() {
  applyFilters();
  writeParams();
  renderMeta();
  renderViewChrome();
  if (state.view === 'year') {
    renderYear();
    document.getElementById('showingLabel').textContent = '2026 year review · seed gator';
    return;
  }
  renderFilter();
  renderEvents();
  renderPagination();
  document.getElementById('order').value = state.order;
  document.getElementById('perPage').value = String(state.limit);
}

function bindTooltips() {
  const tooltip = document.getElementById('tooltip');
  let showTimeout;
  let activeEl = null;
  const isMobile = 'ontouchstart' in window || navigator.maxTouchPoints > 0;

  function formatTooltip(raw) {
    return `<div>${escapeHtml(raw)}</div>`;
  }

  function showTooltip(el, x, y) {
    const text = el.getAttribute('data-tooltip');
    if (!text) return;
    tooltip.innerHTML = formatTooltip(text);
    activeEl = el;
    if (isMobile) {
      tooltip.style.left = '';
      tooltip.style.top = '';
    } else {
      tooltip.style.left = x + 15 + 'px';
      tooltip.style.top = y + 15 + 'px';
    }
    tooltip.classList.add('visible');
    if (!isMobile) {
      const ttRect = tooltip.getBoundingClientRect();
      if (ttRect.right > window.innerWidth - 20) {
        tooltip.style.left = (window.innerWidth - ttRect.width - 20) + 'px';
      }
      if (ttRect.bottom > window.innerHeight - 20) {
        tooltip.style.top = (y - ttRect.height - 30) + 'px';
      }
    }
  }

  function hideTooltip() {
    clearTimeout(showTimeout);
    tooltip.classList.remove('visible');
    activeEl = null;
  }

  document.querySelectorAll('.has-tooltip').forEach((el) => {
    el.addEventListener('mouseenter', function (e) {
      if (isMobile) return;
      clearTimeout(showTimeout);
      showTimeout = setTimeout(() => showTooltip(this, e.clientX, e.clientY), 300);
    });
    el.addEventListener('mouseleave', function () {
      if (isMobile) return;
      hideTooltip();
    });
    el.addEventListener('mousemove', function (e) {
      if (isMobile) return;
      if (tooltip.classList.contains('visible')) {
        tooltip.style.left = (e.clientX + 15) + 'px';
        tooltip.style.top = (e.clientY + 15) + 'px';
      }
    });
    el.addEventListener('click', function (e) {
      if (!isMobile) return;
      e.preventDefault();
      if (activeEl === this) hideTooltip();
      else showTooltip(this, 0, 0);
    });
  });

  document.addEventListener('click', function (e) {
    if (isMobile && activeEl && !e.target.closest('.has-tooltip') && !e.target.closest('.custom-tooltip')) {
      hideTooltip();
    }
  });
}

function barRows(labels, values) {
  const max = Math.max(...values, 1);
  return labels.map((label, i) => {
    const value = values[i] || 0;
    const width = Math.max(2, Math.round((value / max) * 100));
    return `<div class="bar-row"><span class="bar-label">${escapeHtml(label)}</span><span class="bar-track"><span class="bar-fill" style="width:${width}%"></span></span><span class="bar-value">${value.toLocaleString()}</span></div>`;
  }).join('');
}

function computeYearStats() {
  const monthCounts = Array(12).fill(0);
  const injuryCounts = Array(12).fill(0);
  const discoveryCounts = Array(12).fill(0);
  const categoryCounts = {};
  const locationCounts = {};
  const bands = {};
  for (const event of state.allEvents) {
    const monthIndex = Number(String(event.worldTime || '').slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) {
      monthCounts[monthIndex] += 1;
      if (event.injured === true) injuryCounts[monthIndex] += 1;
      if (isDiscovery(event)) discoveryCounts[monthIndex] += 1;
    }
    const cat = event.category || 'system';
    categoryCounts[cat] = (categoryCounts[cat] || 0) + 1;
    if (event.location) locationCounts[event.location] = (locationCounts[event.location] || 0) + 1;
    for (const actor of event.actors || []) {
      if (!/'s Band$/.test(actor) && actor !== 'The Grim Wolves') continue;
      if (!bands[actor]) bands[actor] = { name: actor, events: 0, first: event.worldTime, last: event.worldTime };
      bands[actor].events += 1;
      bands[actor].last = event.worldTime;
    }
  }
  const partyByName = {};
  for (const party of state.world?.parties || []) partyByName[party.name] = party;
  const landmarkByBand = {};
  const landmarkMonths = Array(12).fill(0);
  for (const landmark of state.world?.landmarks || []) {
    const monthIndex = Number(String(landmark.discoveryDate || '').slice(5, 7)) - 1;
    if (monthIndex >= 0 && monthIndex < 12) landmarkMonths[monthIndex] += 1;
    const who = landmark.discoveredBy || 'Unknown';
    landmarkByBand[who] = (landmarkByBand[who] || 0) + 1;
  }
  const bandRows = Object.values(bands)
    .map((band) => ({
      ...band,
      fame: partyByName[band.name]?.fame ?? 0,
      landmarks: landmarkByBand[band.name] || 0,
      wounded: Boolean(partyByName[band.name]?.wounded),
    }))
    .sort((a, b) => b.events - a.events);
  const settlements = (state.world?.settlements || []).map((settlement) => ({
    name: settlement.name,
    events: locationCounts[settlement.name] || 0,
    population: settlement.population,
    mood: settlement.mood,
  })).sort((a, b) => b.events - a.events);
  return {
    monthCounts,
    injuryCounts,
    discoveryCounts,
    landmarkMonths,
    categoryCounts,
    bandRows,
    settlements,
    injuries: injuryCounts.reduce((sum, n) => sum + n, 0),
    discoveries: discoveryCounts.reduce((sum, n) => sum + n, 0),
  };
}

function renderYear() {
  if (!state.yearStats) state.yearStats = computeYearStats();
  const stats = state.yearStats;
  const world = state.world || {};
  const openThreads = (world.storyThreads || []).filter((thread) => !thread.resolved);
  const closedThreads = (world.storyThreads || []).filter((thread) => thread.resolved);
  const weapons = world.legendaryState?.weapons || [];
  const burials = world.dynastyState?.burials || [];
  const extinctions = world.ecologyState?.extinctions || [];
  const prophecies = world.legendaryState?.prophecies || [];
  const categoryOrder = ['road', 'town', 'faction', 'system', 'weather', 'dungeon'];
  const categoryLabels = categoryOrder.filter((cat) => stats.categoryCounts[cat]);
  const categoryValues = categoryLabels.map((cat) => stats.categoryCounts[cat]);

  document.getElementById('yearView').innerHTML = `
    <div class="year-stats">
      <div class="year-stat"><div class="stat-value">${state.allEvents.length.toLocaleString()}</div><div class="stat-label">Events in 2026</div></div>
      <div class="year-stat"><div class="stat-value">${(world.landmarks || []).length.toLocaleString()}</div><div class="stat-label">Landmarks discovered</div></div>
      <div class="year-stat"><div class="stat-value">${stats.bandRows.length}</div><div class="stat-label">Bands that appeared</div></div>
      <div class="year-stat"><div class="stat-value">${stats.injuries.toLocaleString()}</div><div class="stat-label">Injury events</div></div>
    </div>

    <section class="year-section">
      <h3>Events by month</h3>
      <p class="year-note">The chronicle grew from 3,050 events in February to 9,727 in December.</p>
      ${barRows(MONTH_SHORT, stats.monthCounts)}
    </section>

    <section class="year-section">
      <h3>Landmarks discovered by month</h3>
      <p class="year-note">1,806 named places were found. December alone added 323.</p>
      ${barRows(MONTH_SHORT, stats.landmarkMonths)}
    </section>

    <section class="year-section">
      <h3>Events by category</h3>
      ${barRows(categoryLabels, categoryValues)}
    </section>

    <section class="year-section">
      <h3>Settlements</h3>
      <p class="year-note">Windleigh and Azmarin carried most of the late-year traffic. Every town ended the year in a sour mood.</p>
      <table class="year-table">
        <thead><tr><th>Place</th><th class="num">Events</th><th class="num">Population</th><th class="num">Mood</th></tr></thead>
        <tbody>
          ${stats.settlements.map((row) => `<tr><td><a href="#" class="location-link" data-location="${escapeHtml(row.name)}">${escapeHtml(row.name)}</a></td><td class="num">${row.events.toLocaleString()}</td><td class="num">${row.population}</td><td class="num">${row.mood}</td></tr>`).join('')}
        </tbody>
      </table>
    </section>

    <section class="year-section">
      <h3>Bands</h3>
      <p class="year-note">Barbary's Band led the year in events, fame, and landmarks. New companies kept arriving through Christmas week.</p>
      <table class="year-table">
        <thead><tr><th>Band</th><th>First seen</th><th class="num">Events</th><th class="num">Landmarks</th><th class="num">Fame</th></tr></thead>
        <tbody>
          ${stats.bandRows.map((row) => `<tr><td><a href="#" class="actor-link" data-actor="${escapeHtml(row.name)}">${escapeHtml(row.name)}</a></td><td>${escapeHtml(formatWorldDate(row.first).replace(/ \d{2}:\d{2}$/, ''))}</td><td class="num">${row.events.toLocaleString()}</td><td class="num">${row.landmarks}</td><td class="num">${row.fame}</td></tr>`).join('')}
        </tbody>
      </table>
    </section>

    <section class="year-section">
      <h3>Injury events by month</h3>
      ${barRows(MONTH_SHORT, stats.injuryCounts)}
    </section>

    <section class="year-section">
      <h3>Open story threads at year end</h3>
      <p class="year-note">${closedThreads.length} threads resolved during the year. ${openThreads.length} were still open on December 31st.</p>
      <div class="thread-list">
        ${openThreads.map((thread) => `<div class="thread"><div class="thread-title">${escapeHtml(thread.title || 'Untitled')}</div><div class="thread-meta">${escapeHtml(thread.phase || '')} · tension ${escapeHtml(thread.tension ?? '?')} · ${escapeHtml(thread.location || '')} · ${escapeHtml((thread.actors || []).join(', '))}</div><div class="details">${escapeHtml(thread.summary || '')}</div></div>`).join('')}
      </div>
    </section>

    <section class="year-section">
      <h3>Legendary weapons recovered</h3>
      <div class="note-list">
        ${weapons.map((weapon) => `<div class="note"><div class="note-title">${escapeHtml(weapon.name || '')}${weapon.epithet ? `, ${escapeHtml(weapon.epithet)}` : ''}</div><div class="note-meta">${escapeHtml(weapon.owner || 'unclaimed')} · ${escapeHtml(weapon.type || '')}</div></div>`).join('')}
      </div>
    </section>

    <section class="year-section">
      <h3>Deaths recorded in the world</h3>
      <p class="year-note">No party deaths were flagged in the event log. Six named people were buried, all of old age, between January 4th and February 10th. Sixteen local extinctions were recorded, fifteen of them in the first week of January.</p>
      <div class="note-list">
        ${burials.map((burial) => `<div class="note"><div class="note-title">${escapeHtml(burial.npcName || '')}</div><div class="note-meta">${escapeHtml(formatWorldDate(burial.deathDate))} · ${escapeHtml(burial.causeOfDeath || '')} · ${escapeHtml(burial.burialLocation || '')}</div></div>`).join('')}
      </div>
    </section>

    <section class="year-section">
      <h3>Prophecies</h3>
      <p class="year-note">${prophecies.filter((item) => item.fulfilled).length} of ${prophecies.length} recorded prophecies were fulfilled by year end.</p>
      <div class="note-list">
        ${prophecies.slice(0, 8).map((item) => `<div class="note"><div class="note-title">${escapeHtml(item.text || '')}</div><div class="note-meta">${item.fulfilled ? 'Fulfilled' : 'Unfulfilled'} · ${escapeHtml(item.interpretation || '')}</div></div>`).join('')}
      </div>
    </section>
  `;
}

function populateLocationFilter() {
  const select = document.getElementById('locationFilter');
  const locations = [...new Set(state.allEvents.map((event) => event.location).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  select.innerHTML = '<option value="">All places</option>' + locations.map((location) => `<option value="${escapeHtml(location)}">${escapeHtml(location)}</option>`).join('');
}

function setView(view) {
  state.view = view === 'year' ? 'year' : 'chronicle';
  state.page = 1;
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function bindControls() {
  document.getElementById('order').addEventListener('change', (e) => {
    state.order = e.target.value === 'oldest' ? 'oldest' : 'newest';
    state.page = 1;
    render();
  });
  document.getElementById('perPage').addEventListener('change', (e) => {
    state.limit = Number(e.target.value) || 50;
    state.page = 1;
    render();
  });
  document.getElementById('entitySearch').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      state.entity = e.target.value.trim();
      state.page = 1;
      state.view = 'chronicle';
      render();
    }
  });
  document.getElementById('clearFilter').addEventListener('click', (e) => {
    e.preventDefault();
    state.entity = '';
    state.page = 1;
    render();
  });
  document.getElementById('categoryFilter').addEventListener('change', (e) => {
    state.category = e.target.value;
    state.page = 1;
    render();
  });
  document.getElementById('monthFilter').addEventListener('change', (e) => {
    state.month = e.target.value;
    state.page = 1;
    render();
  });
  document.getElementById('locationFilter').addEventListener('change', (e) => {
    state.location = e.target.value;
    state.page = 1;
    render();
  });
  document.getElementById('injuredFilter').addEventListener('change', (e) => {
    state.injuredOnly = e.target.checked;
    state.page = 1;
    render();
  });
  document.getElementById('discoverFilter').addEventListener('change', (e) => {
    state.discoverOnly = e.target.checked;
    state.page = 1;
    render();
  });
  document.querySelector('.view-nav').addEventListener('click', (e) => {
    const link = e.target.closest('[data-view]');
    if (!link) return;
    e.preventDefault();
    setView(link.getAttribute('data-view'));
  });
  document.body.addEventListener('click', (e) => {
    const actor = e.target.closest('[data-actor]');
    if (actor) {
      e.preventDefault();
      state.entity = actor.getAttribute('data-actor') || '';
      state.view = 'chronicle';
      state.page = 1;
      render();
      return;
    }
    const location = e.target.closest('[data-location]');
    if (location) {
      e.preventDefault();
      state.location = location.getAttribute('data-location') || '';
      state.view = 'chronicle';
      state.page = 1;
      render();
    }
  });
  document.getElementById('pagination').addEventListener('click', (e) => {
    const link = e.target.closest('[data-page]');
    if (!link) return;
    e.preventDefault();
    state.page = Number(link.getAttribute('data-page')) || 1;
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

async function main() {
  readParams();
  bindControls();
  try {
    const [worldRes, eventsRes] = await Promise.all([
      fetch('data/world.json'),
      fetch('data/events.jsonl'),
    ]);
    if (!worldRes.ok) throw new Error('Could not load world.json');
    if (!eventsRes.ok) throw new Error('Could not load events.jsonl');
    state.world = await worldRes.json();
    state.allEvents = parseJsonl(await eventsRes.text());
    populateLocationFilter();
    render();
  } catch (err) {
    const error = document.getElementById('error');
    error.hidden = false;
    error.textContent = err.message || String(err);
  }
}

main();
