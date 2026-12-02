// ===========================
// Shared search matching
// ===========================
// Used by the header drawer and the full search page so both rank a query the
// same way. The index is a flat JSON array of { title, url, meta, kind, genres }.

(function () {
  'use strict';

  const kindLabels = {
    movie: 'Movie',
    series: 'TV Series',
    anime: 'Anime',
    event: 'Sport',
    sample: 'Free film',
    book: 'Book'
  };

  const RECENT_KEY = 'pixy:search:recent';
  const RECENT_VERSION = 1;
  const RECENT_LIMIT = 6;

  const cleanQuery = (value) => String(value || '').replace(/\s+/g, ' ').trim();

  const readRecentSearches = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
      const items = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.items) ? parsed.items : []);
      const seen = new Set();

      return items
        .map(cleanQuery)
        .filter(value => value.length >= 2 && value.length <= 80)
        .filter(value => {
          const key = value.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, RECENT_LIMIT);
    } catch (error) {
      return [];
    }
  };

  const writeRecentSearches = (items) => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify({
        version: RECENT_VERSION,
        items: items.slice(0, RECENT_LIMIT)
      }));
    } catch (error) {
      // Recent searches are a convenience; storage may be unavailable.
    }
  };

  const rememberSearch = (query) => {
    const value = cleanQuery(query);
    if (value.length < 2 || value.length > 80) return readRecentSearches();

    const items = readRecentSearches()
      .filter(item => item.toLowerCase() !== value.toLowerCase());
    items.unshift(value);
    writeRecentSearches(items);
    return items.slice(0, RECENT_LIMIT);
  };

  const clearRecentSearches = () => {
    try {
      localStorage.removeItem(RECENT_KEY);
    } catch (error) {
      // Clearing is best-effort when storage is restricted.
    }
    return [];
  };

  // Fold accents so "atletico" matches "Atlético" without changing display.
  const foldText = (value) => {
    const text = String(value || '').toLowerCase();
    return typeof text.normalize === 'function'
      ? text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      : text;
  };

  const termsFor = (query) => foldText(query)
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const aliasesFor = (entry) => (Array.isArray(entry.aliases) ? entry.aliases : [])
    .map(alias => String(alias || '').trim())
    .filter(Boolean);

  const scoreEntry = (entry, terms) => {
    const title = foldText(entry.title);
    const aliasText = foldText(aliasesFor(entry).join(' '));
    const haystack = foldText([
      entry.title || '',
      aliasesFor(entry).join(' '),
      entry.meta || '',
      (entry.genres || []).join(' ')
    ].join(' '));

    if (!terms.every(term => haystack.includes(term))) return -1;
    if (title.startsWith(terms[0])) return 0;
    if (title.includes(terms[0])) return 1;
    if (aliasText.includes(terms[0])) return 2;
    return 3;
  };

  // The original title to show when it is what made the result match.
  const matchedAlias = (entry, query) => {
    const terms = termsFor(query);
    if (!terms.length) return '';

    return aliasesFor(entry).find(alias => {
      const value = foldText(alias);
      return terms.every(term => value.includes(term));
    }) || '';
  };

  // Map each folded character back to its source index so a match found in the
  // accent-folded text can be highlighted in the original title.
  const foldWithMap = (value) => {
    const source = String(value || '');
    let folded = '';
    const map = [];

    for (let index = 0; index < source.length; index += 1) {
      const character = source.charAt(index);
      const plain = typeof character.normalize === 'function'
        ? character.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        : character;
      const lower = plain.toLowerCase();

      for (let offset = 0; offset < lower.length; offset += 1) {
        folded += lower.charAt(offset);
        map.push(index);
      }
    }

    return { folded, map };
  };

  const mergeRanges = (ranges) => {
    const merged = [];
    ranges
      .filter(range => range[1] > range[0])
      .sort((a, b) => a[0] - b[0])
      .forEach(range => {
        const last = merged[merged.length - 1];
        if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
        else merged.push([range[0], range[1]]);
      });
    return merged;
  };

  const highlightRanges = (value, query) => {
    const terms = termsFor(query);
    if (!terms.length) return [];

    const { folded, map } = foldWithMap(value);
    const ranges = [];

    terms.forEach(term => {
      let from = 0;
      while (from <= folded.length - term.length) {
        const at = folded.indexOf(term, from);
        if (at === -1) break;
        ranges.push([map[at], map[at + term.length - 1] + 1]);
        from = at + term.length;
      }
    });

    return mergeRanges(ranges);
  };

  // Append text to an element, wrapping query matches in <mark>.
  const appendHighlighted = (parent, value, query) => {
    const text = String(value || '');
    const ranges = highlightRanges(text, query);

    if (!ranges.length) {
      parent.append(document.createTextNode(text));
      return;
    }

    let cursor = 0;
    ranges.forEach(range => {
      if (range[0] > cursor) parent.append(document.createTextNode(text.slice(cursor, range[0])));
      const mark = document.createElement('mark');
      mark.className = 'search-hit';
      mark.textContent = text.slice(range[0], range[1]);
      parent.append(mark);
      cursor = range[1];
    });

    if (cursor < text.length) parent.append(document.createTextNode(text.slice(cursor)));
  };

  // Returns every match, best first. Callers decide how many to render.
  const search = (entries, query) => {
    const terms = termsFor(query);
    if (!terms.length) return [];

    return (entries || [])
      .map(entry => ({ entry, score: scoreEntry(entry, terms) }))
      .filter(result => result.score >= 0)
      .sort((a, b) => a.score - b.score || a.entry.title.localeCompare(b.entry.title))
      .map(result => result.entry);
  };

  window.PixySearch = {
    kindLabels,
    termsFor,
    scoreEntry,
    matchedAlias,
    appendHighlighted,
    search,
    readRecentSearches,
    rememberSearch,
    clearRecentSearches
  };
})();
