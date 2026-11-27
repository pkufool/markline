import { createTimeline } from "./src/index.js";

const lifeEl = document.getElementById("life");
const statEl = document.getElementById("stat");
const themeEl = document.getElementById("theme");

let tl = null;

function stat(text) {
  statEl.textContent = text;
}

function mount(options) {
  const t0 = performance.now();
  if (tl) tl.destroy();
  tl = createTimeline(lifeEl, options);
  const ms = Math.round(performance.now() - t0);
  const groups = tl.model.groups;
  let lines = 0;
  let events = 0;
  for (let g = 0; g < groups.length; g++) {
    lines += groups[g].lines.length;
    for (let i = 0; i < groups[g].lines.length; i++) {
      events += groups[g].lines[i].events.length;
    }
  }
  stat(
    "渲染 " + ms + "ms · " + groups.length + " 组 / " + lines + " 段 / " + events + " 子事件"
  );
  document.title = (tl.model.title || "Markline").replace(/<[^>]+>/g, "");
}

async function loadSample() {
  stat("加载 sample.md …");
  const res = await fetch("./sample.md");
  mount({ markdown: await res.text() });
  const theme = tl.model.meta && tl.model.meta.theme;
  if (theme) themeEl.value = theme;
}

// 500 lines + 2000 sub-events across 10 groups, deliberately overlapping.
function stressData() {
  const groups = [];
  let id = 0;
  function pad(n) {
    return n < 10 ? "0" + n : String(n);
  }
  function fmt(d) {
    return d.getFullYear() + "/" + pad(d.getMonth() + 1);
  }
  for (let g = 0; g < 10; g++) {
    const lines = [];
    for (let i = 0; i < 50; i++) {
      id++;
      const startYear = 1975 + ((id * 7) % 45);
      const startMonth = (id % 12) + 1;
      const dateStart = new Date(startYear, startMonth - 1, 1 + (id % 28));
      const dateEnd = new Date(
        dateStart.getTime() + (3 + (id % 40)) * 30 * 24 * 3600 * 1000
      );
      const events = [];
      for (let e = 0; e < 4; e++) {
        const span = dateEnd.getTime() - dateStart.getTime();
        const es = new Date(dateStart.getTime() + ((e + 0.5) * span) / 4);
        const ee = new Date(es.getTime() + 8 * 24 * 3600 * 1000);
        events.push({
          date: fmt(es),
          dateStart: es,
          dateEnd: ee,
          name: "子事件 " + id + "-" + e,
          nameText: "子事件 " + id + "-" + e
        });
      }
      lines.push({
        date: fmt(dateStart) + "~" + fmt(dateEnd),
        dateStart: dateStart,
        dateEnd: dateEnd,
        name: "条目 " + id + " · 压力测试用的长名称，用来验证标签截断与 tooltip",
        nameText: "条目 " + id,
        events: events
      });
    }
    groups.push({
      name: "压力分组 " + (g + 1),
      nameText: "压力分组 " + (g + 1),
      bg: null,
      fg: null,
      lines: lines
    });
  }
  return {
    title: "压力测试 · 500 段 / 2000 子事件",
    meta: { "year-length": 100 },
    groups: groups
  };
}

document.getElementById("sample").addEventListener("click", loadSample);
document.getElementById("stress").addEventListener("click", function () {
  stat("生成中 …");
  // let the label paint before the synchronous build
  setTimeout(function () {
    mount({ data: stressData() });
  }, 16);
});
themeEl.addEventListener("change", function () {
  if (tl) tl.setTheme(themeEl.value);
});

loadSample();
