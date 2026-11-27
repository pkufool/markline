// Markdown -> data model. Line syntax is compatible with markline v1, plus
// two extensions: `- theme: <name|css-url>` and `## name {#bg}` / `{#bg,#fg}`.

const DEFAULT_MENTION_URL = "https://github.com/{@mention}";

const RE_DATE =
  /^(\d{4})(?:[/-](\d{1,2})(?:[/-](\d{1,2})(?:[T ](\d{1,2})(?::(\d{1,2})(?::(\d{1,2}))?)?)?)?)?$/;
const RE_YEAR_ONLY = /^\d{4}$/;
const RE_MONTH_ONLY = /^\d{4}[/-]\d{1,2}$/;
const RE_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function isString(object) {
  return Object.prototype.toString.call(object) === "[object String]";
}

// 2014 | 2014/06 | 2014/06/28 | 2014-06-28T10:30 -> Date (local, progressive precision).
export function parseDate(dateString) {
  if (!dateString) return new Date();
  const m = dateString.match(RE_DATE);
  if (!m) return undefined;
  return new Date(
    +m[1],
    parseInt(m[2] || "1", 10) - 1,
    m[3] ? +m[3] : 1,
    m[4] ? +m[4] : 0,
    m[5] ? +m[5] : 0,
    m[6] ? +m[6] : 0
  );
}

// End of a date token: a bare year covers the whole year, a bare month covers
// the whole month, a full day stays a point, "" (open range `2000~`) is "now".
export function parseDateEnd(dateString) {
  const dt = parseDate(dateString) || new Date();
  if (RE_YEAR_ONLY.test(dateString)) {
    dt.setFullYear(dt.getFullYear() + 1);
  } else if (RE_MONTH_ONLY.test(dateString)) {
    if (dt.getMonth() === 11) {
      dt.setFullYear(dt.getFullYear() + 1);
      dt.setMonth(0);
    } else {
      dt.setMonth(dt.getMonth() + 1);
    }
  }
  return dt;
}

// Inline markdown -> HTML string (v1 grammar).
export function parseInline(markdown, meta) {
  meta = meta || {};
  let html = String(markdown == null ? "" : markdown);

  html = html.replace(
    /!\[([^\]]*)\]\(([^)]+)\)/g,
    '<a href="$2" class="img" title="$1" target="_blank" rel="noopener">$1</a>'
  );
  html = html.replace(/\[([^\]]*)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  html = html.replace(/(\*\*|__)(.*?)\1/g, "<strong>$2</strong>");
  html = html.replace(/(\*|_)(.*?)\1/g, "<em>$2</em>");
  html = html.replace(/(~~?)(.*?)\1/g, "<del>$2</del>");
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  if (meta.mention) {
    html = html.replace(/(^|[^a-zA-Z0-9])@([^\s\t,()[\]{}]+)/g, function (all, prefix, name) {
      const base = meta.mention || DEFAULT_MENTION_URL;
      return (
        prefix +
        '<a href="' +
        base.replace(/{@mention}/gi, name) +
        '" target="_blank" rel="noopener">@' +
        name +
        "</a>"
      );
    });
  }

  html = html.replace(/(?:^|[\s\t])#([^\s\t]+)/g, function (all, tagName) {
    const tagColors = meta.tags || meta.tag || {};
    let style = "";
    if (Object.prototype.hasOwnProperty.call(tagColors, tagName)) {
      const pair = String(tagColors[tagName] || "").split(/,[\s\t]+/);
      style = ' style="color:' + pair[0] + ";background-color:" + (pair[1] || "transparent") + ';"';
    }
    return '<span class="ml-tags"' + style + ">#" + tagName + "</span>";
  });

  return html;
}

// `{#bg}` or `{#bg,#fg}` -> colors (invalid tokens simply drop out).
export function parseGroupColors(spec) {
  const out = { bg: null, fg: null };
  const parts = String(spec || "")
    .split(",")
    .map(function (s) {
      return s.trim();
    });
  if (parts[0] && RE_COLOR.test(parts[0])) out.bg = parts[0];
  if (parts[1] && RE_COLOR.test(parts[1])) out.fg = parts[1];
  return out;
}

function stripTags(html) {
  return String(html).replace(/<[^>]*>/g, "");
}

// Derive scale-independent timeline domain. Shared by parse() and the {data} API.
export function finalize(model) {
  let minDate = null;
  let maxDate = null;
  for (let g = 0; g < model.groups.length; g++) {
    const lines = model.groups[g].lines;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!line.dateStart) line.dateStart = new Date();
      if (!line.dateEnd) line.dateEnd = new Date(line.dateStart.getTime());
      if (!minDate || line.dateStart < minDate) minDate = line.dateStart;
      if (!maxDate || line.dateEnd > maxDate) maxDate = line.dateEnd;
    }
  }
  if (!minDate) minDate = new Date();
  if (!maxDate || maxDate <= minDate) maxDate = new Date(minDate.getTime() + 365 * 24 * 60 * 60 * 1000);

  model.firstYear = minDate.getFullYear();
  model.lastYear = maxDate.getFullYear() + 2;
  model.origin = new Date(model.firstYear, 0, 1);
  model.originMs = model.origin.getTime();
  return model;
}

// Parse a full markline document.
export function parse(markdown) {
  const data = { title: "", meta: {}, groups: [] };
  const sourceLines = String(markdown == null ? "" : markdown).split(/\r\n|\r|\n/);

  const reTitle = /^#\s+(.*)$/;
  const reMeta = /^[\+\-*]\s+([^:]+):\s*(.*)$/;
  const reSubMeta = /^[\s\t]+[-*]\s+([^:]+):\s*(.*)$/;
  const reHr = /^-{2,}$/;
  const reGroup = /^#{1,6}\s+(.*)$/;
  const reLine = /^[\+\-*]\s+(([0-9/-]+)(?:~([0-9/-]*))?)\s+(.*)$/;
  const reEvent = /^\s+[\+\-*]\s+(([0-9/-]+)(?:~([0-9/-]*))?)\s+(.*)$/;
  const reGroupColor = /\s*\{([^}]*)\}\s*$/;

  let currentGroup = null;
  let currentLine = null;
  let inline = false; // past the meta block: into groups / lines / events
  let currentMetaName;
  let currentMetaValue;

  function addGroup(rawName) {
    let name = rawName;
    let colors = { bg: null, fg: null };
    const colorMatch = rawName.match(reGroupColor);
    if (colorMatch) {
      colors = parseGroupColors(colorMatch[1]);
      name = rawName.slice(0, colorMatch.index);
    }
    const html = parseInline(name, data.meta);
    currentGroup = {
      name: html,
      nameText: stripTags(html),
      bg: colors.bg,
      fg: colors.fg,
      lines: []
    };
    data.groups.push(currentGroup);
    currentLine = null;
    inline = true;
    return currentGroup;
  }

  for (let i = 0; i < sourceLines.length; i++) {
    const textLine = sourceLines[i];
    let match;

    if ((match = textLine.match(reTitle))) {
      data.title = parseInline(match[1], data.meta);
    } else if (!inline && (match = textLine.match(reMeta))) {
      currentMetaName = match[1];
      currentMetaValue = match[2];
      data.meta[currentMetaName] = currentMetaValue;
    } else if (!inline && (match = textLine.match(reSubMeta))) {
      if (!currentMetaName) continue;
      if (isString(data.meta[currentMetaName])) {
        data.meta[currentMetaName] = { default: currentMetaValue };
      }
      data.meta[currentMetaName][match[1]] = match[2];
    } else if (reHr.test(textLine)) {
      addGroup("");
    } else if ((match = textLine.match(reGroup))) {
      addGroup(match[1]);
    } else if ((match = textLine.match(reLine))) {
      if (!currentGroup) addGroup("");
      const startStr = match[2];
      const endStr = match[3] === undefined ? match[2] : match[3];
      const html = parseInline(match[4], data.meta);
      currentLine = {
        date: match[1],
        dateStart: parseDate(startStr),
        dateEnd: parseDateEnd(endStr),
        name: html,
        nameText: stripTags(html),
        events: []
      };
      currentGroup.lines.push(currentLine);
      inline = true;
    } else if ((match = textLine.match(reEvent))) {
      if (!currentLine) continue;
      const startStr = match[2];
      const endStr = match[3] === undefined ? match[2] : match[3];
      const html = parseInline(match[4], data.meta);
      currentLine.events.push({
        date: match[1],
        dateStart: parseDate(startStr),
        dateEnd: parseDateEnd(endStr),
        name: html,
        nameText: stripTags(html)
      });
      inline = true;
    }
  }

  return finalize(data);
}
