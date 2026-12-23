// @bun
// src/tui.tsx
import { createComponent as _$createComponent4 } from "@opentui/solid";
import { effect as _$effect5 } from "@opentui/solid";
import { insertNode as _$insertNode4 } from "@opentui/solid";
import { insert as _$insert5 } from "@opentui/solid";
import { use as _$use2 } from "@opentui/solid";
import { setProp as _$setProp5 } from "@opentui/solid";
import { createElement as _$createElement5 } from "@opentui/solid";
import { readFileSync } from "fs";
import { CliRenderEvents as CliRenderEvents2, CodeRenderable, InputRenderable, SyntaxStyle, TextAttributes, isRenderable } from "@opentui/core";
import { Show as Show4, createEffect as createEffect3, createMemo as createMemo3, createSignal as createSignal4, onCleanup as onCleanup3 } from "solid-js";
import { useTerminalDimensions as useTerminalDimensions2, useRenderer } from "@opentui/solid";

// src/components/skills-panel.tsx
import { createComponent as _$createComponent } from "@opentui/solid";
import { effect as _$effect2 } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { insert as _$insert2 } from "@opentui/solid";
import { memo as _$memo2 } from "@opentui/solid";
import { setProp as _$setProp2 } from "@opentui/solid";
import { createElement as _$createElement2 } from "@opentui/solid";
import { For, Show, createMemo, createSignal as createSignal2 } from "solid-js";

// src/skill-data.ts
import { posix, win32 } from "path";
var compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
var estimateTokens = (text) => Math.ceil(Buffer.byteLength(text, "utf8") / 4);
var formatTokenCount = (tokens) => compactNumber.format(tokens).toLowerCase();
function renderSkillListing(skill) {
  return [
    "  <skill>",
    `    <id>${skill.id}</id>`,
    `    <name>${skill.name}</name>`,
    `    <description>${skill.description}</description>`,
    "  </skill>"
  ].join(`
`);
}
function estimateSkillListingTotal(skills) {
  const visible = skills.filter((skill) => skill.modelVisible !== false && skill.description !== undefined).sort((a, b) => a.id.localeCompare(b.id));
  if (visible.some((skill) => skill.name === undefined))
    return;
  if (visible.length === 0)
    return 0;
  return estimateTokens([
    "Skills provide specialized instructions and workflows for specific tasks.",
    "Use the skill tool to load a skill when a task matches its description.",
    "The user may also invoke a skill directly. When that happens, its instructions appear in the conversation as a <skill_content> block, the same shape the skill tool returns. A skill that is already present this way does not need to be invoked again.",
    "<available_skills>",
    ...visible.map(renderSkillListing),
    "</available_skills>"
  ].join(`
`));
}
var pathFor = (path) => /^(?:[a-z]:[\\/]|\\\\)/i.test(path) ? win32 : posix;
function renderSkillLoad(skill) {
  if (skill.name === undefined || !skill.path)
    return;
  const path = pathFor(skill.path);
  const files = path.basename(skill.path) === "SKILL.md" ? skill.fileSamples : [];
  if (files === undefined)
    return;
  return [
    `<skill_content name="${skill.name}">`,
    `# Skill: ${skill.name}`,
    "",
    skill.content.trim(),
    "",
    `Base directory for this skill: ${path.dirname(skill.path)}`,
    "Relative paths in this skill (e.g., scripts/, reference/) are relative to this base directory.",
    "Note: file list is sampled.",
    "",
    "<skill_files>",
    ...files.map((file) => `<file>${file}</file>`),
    "</skill_files>",
    "</skill_content>"
  ].join(`
`);
}
function estimateSkillTokens(skill, mode) {
  if (skill.name === undefined)
    return;
  const listing = skill.modelVisible === false || skill.description === undefined ? 0 : estimateTokens(renderSkillListing(skill));
  if (mode === "listing")
    return listing;
  const output = renderSkillLoad(skill);
  if (output === undefined)
    return;
  const load = estimateTokens(output);
  return mode === "loaded-total" ? listing + load : load;
}
async function loadSkillFileSamples(ctx, skill, location, signal) {
  if (!skill.path || skill.name === undefined)
    return;
  const path = pathFor(skill.path);
  if (path.basename(skill.path) !== "SKILL.md")
    return [];
  const files = [];
  const visit = async (directory) => {
    if (signal?.aborted)
      return;
    const response = await ctx.client.file.list({ location, path: directory }, { signal });
    if (signal?.aborted)
      return;
    const base = response.location.directory ?? location.directory;
    if (!base)
      throw new Error("File sample location is unavailable");
    const entries = response.data.map((entry) => {
      const absolute = path.resolve(base, entry.path);
      const relative = path.relative(directory, absolute);
      if (!relative || relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
        throw new Error("File sample escaped its skill directory");
      }
      return { type: entry.type, absolute, key: absolute + (entry.type === "directory" ? path.sep : "") };
    }).sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
    for (const entry of entries) {
      if (signal?.aborted || files.length === 10)
        return;
      if (entry.type === "directory")
        await visit(entry.absolute);
      else if (path.basename(entry.absolute) !== "SKILL.md")
        files.push(entry.absolute);
    }
  };
  await visit(path.dirname(skill.path));
  return signal?.aborted ? undefined : files;
}
async function loadAvailableSkills(ctx, location = ctx.location ?? ctx.data.location.default()) {
  await Promise.all([
    ctx.data.location.skill.sync(location),
    ctx.data.location.agent.sync(location)
  ]);
  return toSummaries(ctx.data.location.skill.list(location) ?? []);
}
function matches(input, pattern) {
  let escaped = pattern.replaceAll("\\", "/").replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  if (escaped.endsWith(" .*"))
    escaped = escaped.slice(0, -3) + "( .*)?";
  return new RegExp(`^${escaped}$`, process.platform === "win32" ? "si" : "s").test(input.replaceAll("\\", "/"));
}
function isModelVisible(entry, id, rules) {
  if (entry.description === undefined || entry.autoinvoke === false)
    return false;
  const permission = rules.find((rule) => matches("skill", rule.action) && matches(id, rule.resource));
  return permission?.effect !== "deny";
}
function toSummaries(skills, permissions = [], loadedIDs, mode = "model") {
  const deduped = new Map;
  const rules = [...permissions].reverse();
  for (const entry of skills) {
    if (typeof entry.id !== "string" || !entry.id)
      continue;
    const id = entry.id;
    const modelVisible = isModelVisible(entry, id, rules);
    if (mode === "loaded" && !loadedIDs?.has(id))
      continue;
    if (mode === "model" && !modelVisible && !loadedIDs?.has(id))
      continue;
    deduped.set(id, deduped.get(id) ?? {
      id: entry.id,
      name: entry.name,
      description: entry.description,
      path: entry.path,
      content: entry.content ?? "",
      modelVisible
    });
  }
  for (const id of loadedIDs ?? []) {
    if (typeof id === "string" && id && !deduped.has(id))
      deduped.set(id, { id, content: "", modelVisible: false });
  }
  return [...deduped.values()].sort((a, b) => a.id.localeCompare(b.id));
}
var EMPTY_SKILL_IDS = new Set;
function sortSkillsByLoaded(skills, loaded, invoking = EMPTY_SKILL_IDS) {
  return [...skills].sort((left, right) => Number(invoking.has(right.id)) - Number(invoking.has(left.id)) || Number(loaded.has(right.id)) - Number(loaded.has(left.id)) || Number(left.modelVisible === false) - Number(right.modelVisible === false) || (left.name ?? left.id).localeCompare(right.name ?? right.id) || left.id.localeCompare(right.id));
}
function extractMessageSkillLoads(message) {
  const m = message;
  if (m.type === "assistant" && Array.isArray(m.content)) {
    const ids = [];
    for (const entry of m.content) {
      const s = entry;
      if (s.type !== "tool" || s.name !== "skill" || s.state?.status !== "completed" || typeof s.state.input?.id !== "string" || s.state.input.id.length === 0)
        continue;
      if ((Array.isArray(s.state.content) ? s.state.content : []).some((part) => typeof part?.text === "string" && part.text.startsWith('<skill_content name="')))
        ids.push(s.state.input.id);
    }
    return ids;
  }
  if (m.type === "skill" && typeof m.skill === "string" && m.skill.length > 0) {
    return [m.skill];
  }
  if (m.type === "user" && Array.isArray(m.skills)) {
    return m.skills.map((attachment) => attachment?.id).filter((id) => typeof id === "string" && id.length > 0);
  }
  return [];
}
function streamingSkillID(input) {
  try {
    const parsed = JSON.parse(input);
    if (typeof parsed?.id === "string" && parsed.id.length > 0)
      return parsed.id;
  } catch {}
  const key = '"id"';
  const at = input.indexOf(key);
  if (at < 0)
    return;
  const colon = input.indexOf(":", at + key.length);
  if (colon < 0)
    return;
  let i = colon + 1;
  while (i < input.length && (input[i] === " " || input[i] === "\t" || input[i] === `
` || input[i] === "\r"))
    i++;
  if (input[i] !== '"')
    return;
  i++;
  let out = "";
  while (i < input.length) {
    const c = input[i++];
    if (c === '"')
      return out.length > 0 ? out : undefined;
    if (c === "\\") {
      if (i >= input.length)
        return;
      const esc = input[i++];
      if (esc === '"' || esc === "\\" || esc === "/")
        out += esc;
      else
        return;
    } else
      out += c;
  }
  return;
}
function extractMessageInvokingSkills(message) {
  const m = message;
  if (m.type !== "assistant" || !Array.isArray(m.content))
    return [];
  const ids = [];
  for (const entry of m.content) {
    const s = entry;
    if (s.type !== "tool" || s.name !== "skill" || !s.state)
      continue;
    if (s.state.status !== "running" && s.state.status !== "streaming" && s.state.status !== "pending")
      continue;
    let id;
    if (typeof s.state.input === "string")
      id = streamingSkillID(s.state.input);
    else if (s.state.input && typeof s.state.input === "object") {
      id = s.state.input.id;
    }
    if (typeof id === "string" && id.length > 0)
      ids.push(id);
  }
  return ids;
}
function extractInvokingSkillIDs(messages) {
  const list = messages;
  if (list.at(-1)?.type === "idle")
    return new Set;
  let start = -1;
  for (let index = list.length - 1;index >= 0; index--) {
    if (list[index]?.type === "user") {
      start = index;
      break;
    }
  }
  if (start < 0)
    return new Set;
  const ids = new Set;
  for (let index = start;index < list.length; index++) {
    const message = list[index];
    for (const id of extractMessageSkillLoads(message))
      ids.add(id);
    for (const id of extractMessageInvokingSkills(message))
      ids.add(id);
  }
  return ids;
}
function extractSkillLoadState(messages) {
  const loaded = new Set;
  let compactionID;
  for (const message of messages) {
    const entry = message;
    if (entry.type === "compaction" && entry.status === "completed") {
      loaded.clear();
      compactionID = entry.id;
    }
    for (const id of extractMessageSkillLoads(message))
      loaded.add(id);
  }
  return { loaded, compactionID };
}
async function backfillLoadedSkills(ctx, sessionID, signal) {
  const loaded = new Set;
  let cursor;
  do {
    if (signal?.aborted)
      return;
    const page = await ctx.client.message.list({
      sessionID,
      limit: 200,
      ...cursor ? { cursor } : { order: "desc" }
    });
    if (signal?.aborted)
      return;
    for (const message of page.data) {
      if (message.type === "compaction" && message.status === "completed") {
        return { loaded, compactionID: message.id };
      }
      for (const id of extractMessageSkillLoads(message))
        loaded.add(id);
    }
    cursor = page.cursor?.next;
  } while (cursor);
  return { loaded };
}

// src/components/activity-spinner.tsx
import { effect as _$effect } from "@opentui/solid";
import { insert as _$insert } from "@opentui/solid";
import { memo as _$memo } from "@opentui/solid";
import { setProp as _$setProp } from "@opentui/solid";
import { createElement as _$createElement } from "@opentui/solid";
import { createEffect, createSignal, onCleanup } from "solid-js";
var SPINNER_FRAMES = ["\u280B", "\u2819", "\u2839", "\u2838", "\u283C", "\u2834", "\u2826", "\u2827", "\u2807", "\u280F"];
var SPINNER_INTERVAL_MS = 100;
var USED_GLYPH = "\u2726";
var USED_COLOR = "#60a5fa";
function ActivityIndicator(props) {
  const [frame, setFrame] = createSignal(0);
  const used = () => props.used?.() ?? false;
  createEffect(() => {
    if (!props.active()) {
      setFrame(0);
      return;
    }
    setFrame(0);
    const timer = setInterval(() => {
      setFrame((index) => (index + 1) % SPINNER_FRAMES.length);
    }, SPINNER_INTERVAL_MS);
    onCleanup(() => clearInterval(timer));
  });
  return (() => {
    var _el$ = _$createElement("text");
    _$setProp(_el$, "flexShrink", 0);
    _$insert(_el$, (() => {
      var _c$ = _$memo(() => !!props.active());
      return () => _c$() ? SPINNER_FRAMES[frame()] : _$memo(() => !!used())() ? USED_GLYPH : props.idle ?? "\u2022";
    })());
    _$effect((_$p) => _$setProp(_el$, "fg", props.active() ? props.color() : used() ? USED_COLOR : props.color(), _$p));
    return _el$;
  })();
}

// src/components/skills-panel.tsx
var DEFAULT_VISIBLE_SKILLS = 5;
function SkillsPanel(props) {
  const activeColor = () => props.theme().text.feedback.success.base;
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff";
  const [showAll, setShowAll] = createSignal2(false);
  const displayedSkills = createMemo(() => {
    const loaded = props.loadedIDs();
    return sortSkillsByLoaded(props.skills(), loaded, props.invokingIDs());
  });
  const hiddenCount = createMemo(() => Math.max(0, displayedSkills().length - DEFAULT_VISIBLE_SKILLS));
  const visibleSkills = createMemo(() => showAll() || displayedSkills().length <= DEFAULT_VISIBLE_SKILLS ? displayedSkills() : displayedSkills().slice(0, DEFAULT_VISIBLE_SKILLS));
  const loadedCount = createMemo(() => displayedSkills().filter((skill) => props.loadedIDs().has(skill.id)).length);
  const [stateWidth, setStateWidth] = createSignal2(0);
  const totalCount = () => props.scope() === "registered" ? props.registeredCount() : props.modelVisibleCount();
  const fullState = () => props.scope() === "loaded" ? `(${loadedCount()} loaded)` : `(${loadedCount()} loaded \xB7 ${totalCount()} ${props.scope() === "registered" ? "registered" : "visible"})`;
  const state = () => fullState().length <= stateWidth() ? fullState() : props.scope() === "loaded" ? `(${loadedCount()})` : `(${loadedCount()}/${totalCount()})`;
  const estimates = createMemo(() => {
    const mode = props.tokenMode();
    return new Map(mode === "off" ? [] : displayedSkills().map((skill) => [skill.id, estimateSkillTokens(skill, mode)]));
  });
  const tokenLabel = (tokens) => tokens === undefined ? "-" : `~${formatTokenCount(tokens)} tok`;
  const totalTokens = createMemo(() => {
    const visible = displayedSkills().filter((skill) => skill.modelVisible);
    const mode = props.tokenMode();
    if (mode === "listing")
      return tokenLabel(estimateSkillListingTotal(visible));
    const counts = visible.map((skill) => mode === "loaded-total" ? estimateSkillTokens(skill, "load-delta") : estimates().get(skill.id));
    if (counts.some((count) => count === undefined))
      return tokenLabel(undefined);
    const load = counts.reduce((sum, count) => sum + count, 0);
    const listing = mode === "loaded-total" ? estimateSkillListingTotal(visible) : 0;
    return tokenLabel(listing === undefined ? undefined : listing + load);
  });
  const tokenWidth = createMemo(() => Math.max(totalTokens().length, ...[...estimates().values()].map((count) => tokenLabel(count).length)));
  return (() => {
    var _el$ = _$createElement2("box"), _el$2 = _$createElement2("box"), _el$3 = _$createElement2("text"), _el$4 = _$createElement2("text"), _el$5 = _$createElement2("b");
    _$insertNode(_el$, _el$2);
    _$setProp2(_el$, "flexDirection", "column");
    _$setProp2(_el$, "paddingRight", 1);
    _$insertNode(_el$2, _el$3);
    _$insertNode(_el$2, _el$4);
    _$setProp2(_el$2, "id", "skills-panel.header");
    _$setProp2(_el$2, "width", "100%");
    _$setProp2(_el$2, "flexDirection", "row");
    _$setProp2(_el$2, "gap", 1);
    _$setProp2(_el$2, "onMouseUp", (event) => {
      if (event.button !== 0 && event.button !== 2)
        return;
      event.preventDefault();
      event.stopPropagation();
      props.onToggle();
    });
    _$setProp2(_el$3, "flexShrink", 0);
    _$insert2(_el$3, () => props.collapsed() ? "\u25B6" : "\u25BC");
    _$insertNode(_el$4, _el$5);
    _$setProp2(_el$4, "flexShrink", 0);
    _$insertNode(_el$5, _$createTextNode(`Skills`));
    _$insert2(_el$2, _$createComponent(Show, {
      get when() {
        return props.showState();
      },
      get fallback() {
        return (() => {
          var _el$11 = _$createElement2("box");
          _$setProp2(_el$11, "flexGrow", 1);
          return _el$11;
        })();
      },
      get children() {
        var _el$7 = _$createElement2("box"), _el$8 = _$createElement2("text");
        _$insertNode(_el$7, _el$8);
        _$setProp2(_el$7, "onSizeChange", function() {
          setStateWidth(this.width);
        });
        _$setProp2(_el$7, "flexGrow", 1);
        _$setProp2(_el$7, "minWidth", 0);
        _$setProp2(_el$7, "height", 1);
        _$setProp2(_el$7, "flexShrink", 1);
        _$setProp2(_el$8, "width", "100%");
        _$setProp2(_el$8, "height", 1);
        _$setProp2(_el$8, "wrapMode", "none");
        _$setProp2(_el$8, "truncate", true);
        _$effect2((_p$) => {
          var _v$ = state(), _v$2 = props.theme().text.muted;
          _v$ !== _p$.e && (_p$.e = _$setProp2(_el$8, "content", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp2(_el$8, "fg", _v$2, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$7;
      }
    }), null);
    _$insert2(_el$2, _$createComponent(Show, {
      get when() {
        return props.tokenMode() !== "off";
      },
      get children() {
        var _el$9 = _$createElement2("text");
        _$setProp2(_el$9, "id", "skills-panel.total-tokens");
        _$setProp2(_el$9, "height", 1);
        _$setProp2(_el$9, "flexShrink", 0);
        _$setProp2(_el$9, "textAlign", "right");
        _$insert2(_el$9, totalTokens);
        _$effect2((_p$) => {
          var _v$3 = tokenWidth(), _v$4 = props.theme().text.muted;
          _v$3 !== _p$.e && (_p$.e = _$setProp2(_el$9, "width", _v$3, _p$.e));
          _v$4 !== _p$.t && (_p$.t = _$setProp2(_el$9, "fg", _v$4, _p$.t));
          return _p$;
        }, {
          e: undefined,
          t: undefined
        });
        return _el$9;
      }
    }), null);
    _$insert2(_el$, _$createComponent(Show, {
      get when() {
        return !props.collapsed();
      },
      get children() {
        return _$createComponent(Show, {
          get when() {
            return displayedSkills().length > 0;
          },
          get fallback() {
            return (() => {
              var _el$12 = _$createElement2("text");
              _$setProp2(_el$12, "width", "100%");
              _$setProp2(_el$12, "flexShrink", 0);
              _$setProp2(_el$12, "wrapMode", "char");
              _$insert2(_el$12, () => props.emptyMessage());
              _$effect2((_$p) => _$setProp2(_el$12, "fg", props.theme().text.muted, _$p));
              return _el$12;
            })();
          },
          get children() {
            return [_$createComponent(For, {
              get each() {
                return visibleSkills();
              },
              children: (skill) => {
                const loaded = () => props.loadedIDs().has(skill.id);
                const invoking = () => props.invokingIDs().has(skill.id);
                const used = () => loaded() && !props.dismissedIDs().has(skill.id);
                const color = () => loaded() || invoking() ? normalColor() : props.scope() === "model" && skill.modelVisible === false ? props.theme().text.muted : normalColor();
                const onRowMouseUp = (event) => {
                  if (event.button !== 0 && event.button !== 1 && event.button !== 2)
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  props.onSkillClick(skill, event.button);
                };
                return (() => {
                  var _el$13 = _$createElement2("box"), _el$14 = _$createElement2("text");
                  _$insertNode(_el$13, _el$14);
                  _$setProp2(_el$13, "width", "100%");
                  _$setProp2(_el$13, "flexDirection", "row");
                  _$setProp2(_el$13, "columnGap", 1);
                  _$setProp2(_el$13, "onMouseUp", onRowMouseUp);
                  _$insert2(_el$13, _$createComponent(ActivityIndicator, {
                    active: invoking,
                    used,
                    color: () => invoking() ? activeColor() : color()
                  }), _el$14);
                  _$setProp2(_el$14, "flexGrow", 1);
                  _$setProp2(_el$14, "minWidth", 0);
                  _$setProp2(_el$14, "height", 1);
                  _$setProp2(_el$14, "flexShrink", 1);
                  _$setProp2(_el$14, "wrapMode", "none");
                  _$setProp2(_el$14, "truncate", true);
                  _$insert2(_el$14, () => skill.name ?? skill.id);
                  _$insert2(_el$13, _$createComponent(Show, {
                    get when() {
                      return props.tokenMode() !== "off";
                    },
                    get children() {
                      var _el$15 = _$createElement2("text");
                      _$setProp2(_el$15, "height", 1);
                      _$setProp2(_el$15, "flexShrink", 0);
                      _$setProp2(_el$15, "textAlign", "right");
                      _$insert2(_el$15, () => tokenLabel(estimates().get(skill.id)));
                      _$effect2((_p$) => {
                        var _v$9 = `skills-panel.${skill.id}.tokens`, _v$0 = tokenWidth(), _v$1 = props.theme().text.muted;
                        _v$9 !== _p$.e && (_p$.e = _$setProp2(_el$15, "id", _v$9, _p$.e));
                        _v$0 !== _p$.t && (_p$.t = _$setProp2(_el$15, "width", _v$0, _p$.t));
                        _v$1 !== _p$.a && (_p$.a = _$setProp2(_el$15, "fg", _v$1, _p$.a));
                        return _p$;
                      }, {
                        e: undefined,
                        t: undefined,
                        a: undefined
                      });
                      return _el$15;
                    }
                  }), null);
                  _$effect2((_p$) => {
                    var _v$10 = `skills-panel.${skill.id}`, _v$11 = color();
                    _v$10 !== _p$.e && (_p$.e = _$setProp2(_el$13, "id", _v$10, _p$.e));
                    _v$11 !== _p$.t && (_p$.t = _$setProp2(_el$14, "fg", _v$11, _p$.t));
                    return _p$;
                  }, {
                    e: undefined,
                    t: undefined
                  });
                  return _el$13;
                })();
              }
            }), _$createComponent(Show, {
              get when() {
                return hiddenCount() > 0;
              },
              get children() {
                var _el$0 = _$createElement2("box"), _el$1 = _$createElement2("text"), _el$10 = _$createElement2("text");
                _$insertNode(_el$0, _el$1);
                _$insertNode(_el$0, _el$10);
                _$setProp2(_el$0, "id", "skills-panel.more");
                _$setProp2(_el$0, "width", "100%");
                _$setProp2(_el$0, "flexDirection", "row");
                _$setProp2(_el$0, "columnGap", 1);
                _$setProp2(_el$0, "onMouseUp", (event) => {
                  if (event.button !== 0 && event.button !== 2)
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  setShowAll((value) => !value);
                });
                _$setProp2(_el$1, "flexShrink", 0);
                _$insert2(_el$1, () => showAll() ? "\u25BE" : "\u25B8");
                _$setProp2(_el$10, "flexGrow", 1);
                _$setProp2(_el$10, "minWidth", 0);
                _$setProp2(_el$10, "height", 1);
                _$setProp2(_el$10, "flexShrink", 1);
                _$setProp2(_el$10, "wrapMode", "none");
                _$setProp2(_el$10, "truncate", true);
                _$insert2(_el$10, (() => {
                  var _c$ = _$memo2(() => !!showAll());
                  return () => _c$() ? "Show less" : hiddenCount() + " more";
                })());
                _$effect2((_p$) => {
                  var _v$5 = props.theme().text.muted, _v$6 = props.theme().text.muted;
                  _v$5 !== _p$.e && (_p$.e = _$setProp2(_el$1, "fg", _v$5, _p$.e));
                  _v$6 !== _p$.t && (_p$.t = _$setProp2(_el$10, "fg", _v$6, _p$.t));
                  return _p$;
                }, {
                  e: undefined,
                  t: undefined
                });
                return _el$0;
              }
            })];
          }
        });
      }
    }), null);
    _$effect2((_p$) => {
      var _v$7 = normalColor(), _v$8 = normalColor();
      _v$7 !== _p$.e && (_p$.e = _$setProp2(_el$3, "fg", _v$7, _p$.e));
      _v$8 !== _p$.t && (_p$.t = _$setProp2(_el$4, "fg", _v$8, _p$.t));
      return _p$;
    }, {
      e: undefined,
      t: undefined
    });
    return _el$;
  })();
}

// src/components/mcp-panel.tsx
import { createTextNode as _$createTextNode2 } from "@opentui/solid";
import { insertNode as _$insertNode2 } from "@opentui/solid";
import { createComponent as _$createComponent2 } from "@opentui/solid";
import { effect as _$effect3 } from "@opentui/solid";
import { insert as _$insert3 } from "@opentui/solid";
import { memo as _$memo3 } from "@opentui/solid";
import { setProp as _$setProp3 } from "@opentui/solid";
import { createElement as _$createElement3 } from "@opentui/solid";
import { For as For2, Show as Show2, createMemo as createMemo2 } from "solid-js";
var COLLAPSIBLE_SERVER_COUNT = 2;
var statusLabel = (status) => {
  if (status === "connected")
    return "Connected";
  if (status === "pending")
    return "Connecting";
  if (status === "failed")
    return "Error";
  if (status === "disabled")
    return "Disabled";
  if (status === "needs_auth")
    return "Sign in";
  return status;
};
function McpPanel(props) {
  const [view, mutateView] = props.ctx.storage.store("mcpView", {
    initial: {
      open: true
    }
  });
  const collapsible = () => props.servers().length > COLLAPSIBLE_SERVER_COUNT;
  const open = () => !collapsible() || view.open;
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff";
  const activeColor = () => props.theme().text.feedback.success.base ?? "#22c55e";
  const activeCount = createMemo2(() => props.servers().filter((server) => server.status.status === "connected").length);
  const errorCount = createMemo2(() => props.servers().filter((server) => server.status.status === "failed" || server.status.status === "needs_auth").length);
  const collapsedSummary = () => {
    const errors = errorCount();
    return `(${activeCount()} active${errors > 0 ? `, ${errors} error${errors > 1 ? "s" : ""}` : ""})`;
  };
  const dotColor = (server) => {
    if (props.invoking().has(server.name))
      return activeColor();
    switch (server.status.status) {
      case "failed":
        return props.theme().text.feedback.error.base;
      case "needs_auth":
        return props.theme().text.feedback.warning.base;
      case "disabled":
      case "pending":
        return props.theme().text.muted;
      default:
        return normalColor();
    }
  };
  const nameColor = (server) => {
    switch (server.status.status) {
      case "failed":
        return props.theme().text.feedback.error.base;
      case "needs_auth":
        return props.theme().text.feedback.warning.base;
      default:
        return normalColor();
    }
  };
  const statusColor = (status) => {
    if (status === "failed")
      return props.theme().text.feedback.error.base;
    if (status === "needs_auth")
      return props.theme().text.feedback.warning.base;
    return props.theme().text.muted;
  };
  const toggle = () => {
    if (!collapsible())
      return;
    mutateView((draft) => {
      draft.open = !draft.open;
    }).catch((error) => console.error("Failed to persist MCP sidebar state", error));
  };
  return _$createComponent2(Show2, {
    get when() {
      return props.servers().length > 0;
    },
    get children() {
      var _el$ = _$createElement3("box"), _el$2 = _$createElement3("box"), _el$4 = _$createElement3("text"), _el$5 = _$createElement3("b"), _el$7 = _$createElement3("text");
      _$insertNode2(_el$, _el$2);
      _$setProp3(_el$, "flexDirection", "column");
      _$setProp3(_el$, "paddingRight", 1);
      _$insertNode2(_el$2, _el$4);
      _$insertNode2(_el$2, _el$7);
      _$setProp3(_el$2, "id", "mcp-panel.header");
      _$setProp3(_el$2, "width", "100%");
      _$setProp3(_el$2, "flexDirection", "row");
      _$setProp3(_el$2, "gap", 1);
      _$setProp3(_el$2, "onMouseDown", (event) => {
        if (!collapsible())
          return;
        event.preventDefault();
        event.stopPropagation();
        toggle();
      });
      _$insert3(_el$2, _$createComponent2(Show2, {
        get when() {
          return collapsible();
        },
        get children() {
          var _el$3 = _$createElement3("text");
          _$setProp3(_el$3, "flexShrink", 0);
          _$insert3(_el$3, () => open() ? "\u25BC" : "\u25B6");
          _$effect3((_$p) => _$setProp3(_el$3, "fg", normalColor(), _$p));
          return _el$3;
        }
      }), _el$4);
      _$insertNode2(_el$4, _el$5);
      _$setProp3(_el$4, "flexShrink", 0);
      _$insertNode2(_el$5, _$createTextNode2(`MCP`));
      _$insertNode2(_el$7, _$createTextNode2(`\u2699`));
      _$setProp3(_el$7, "id", "mcp-panel.manage");
      _$setProp3(_el$7, "flexShrink", 0);
      _$setProp3(_el$7, "onMouseDown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      _$setProp3(_el$7, "onMouseUp", (event) => {
        if (event.button !== 0)
          return;
        event.preventDefault();
        event.stopPropagation();
        props.onManageServers();
      });
      _$insert3(_el$2, _$createComponent2(Show2, {
        get when() {
          return _$memo3(() => !!collapsible())() && !open();
        },
        get children() {
          var _el$9 = _$createElement3("text");
          _$setProp3(_el$9, "flexShrink", 0);
          _$insert3(_el$9, collapsedSummary);
          _$effect3((_$p) => _$setProp3(_el$9, "fg", props.theme().text.muted, _$p));
          return _el$9;
        }
      }), null);
      _$insert3(_el$, _$createComponent2(Show2, {
        get when() {
          return open();
        },
        get children() {
          return _$createComponent2(For2, {
            get each() {
              return props.servers();
            },
            children: (server) => {
              const invoking = () => props.invoking().has(server.name);
              const used = () => props.used().has(server.name) && !props.dismissed().has(server.name);
              const retryable = () => server.status.status === "failed" || server.status.status === "disabled";
              const retry = (event) => {
                if (!retryable())
                  return;
                event.preventDefault();
                event.stopPropagation();
                if (event.button !== 0)
                  return;
                props.onServerRetry(server);
              };
              return (() => {
                var _el$0 = _$createElement3("box"), _el$1 = _$createElement3("text"), _el$10 = _$createElement3("b"), _el$11 = _$createElement3("text");
                _$insertNode2(_el$0, _el$1);
                _$insertNode2(_el$0, _el$11);
                _$setProp3(_el$0, "width", "100%");
                _$setProp3(_el$0, "flexDirection", "row");
                _$setProp3(_el$0, "gap", 1);
                _$setProp3(_el$0, "minWidth", 0);
                _$setProp3(_el$0, "onMouseUp", (event) => {
                  if (event.button !== 0 && event.button !== 1 && event.button !== 2)
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  props.onServerClick(server);
                });
                _$insert3(_el$0, _$createComponent2(ActivityIndicator, {
                  active: invoking,
                  used,
                  color: () => invoking() ? activeColor() : dotColor(server)
                }), _el$1);
                _$insertNode2(_el$1, _el$10);
                _$setProp3(_el$1, "flexGrow", 1);
                _$setProp3(_el$1, "minWidth", 0);
                _$setProp3(_el$1, "height", 1);
                _$setProp3(_el$1, "flexShrink", 1);
                _$setProp3(_el$1, "wrapMode", "none");
                _$setProp3(_el$1, "truncate", true);
                _$insert3(_el$10, () => server.name);
                _$setProp3(_el$11, "wrapMode", "none");
                _$setProp3(_el$11, "flexShrink", 0);
                _$insert3(_el$11, _$createComponent2(Show2, {
                  get when() {
                    return retryable();
                  },
                  get fallback() {
                    return statusLabel(server.status.status);
                  },
                  get children() {
                    var _el$12 = _$createElement3("u");
                    _$insert3(_el$12, () => statusLabel(server.status.status));
                    return _el$12;
                  }
                }));
                _$effect3((_p$) => {
                  var _v$3 = `mcp-panel.${server.name}`, _v$4 = nameColor(server), _v$5 = `mcp-panel.${server.name}.status`, _v$6 = statusColor(server.status.status), _v$7 = retryable() ? retry : undefined;
                  _v$3 !== _p$.e && (_p$.e = _$setProp3(_el$0, "id", _v$3, _p$.e));
                  _v$4 !== _p$.t && (_p$.t = _$setProp3(_el$1, "fg", _v$4, _p$.t));
                  _v$5 !== _p$.a && (_p$.a = _$setProp3(_el$11, "id", _v$5, _p$.a));
                  _v$6 !== _p$.o && (_p$.o = _$setProp3(_el$11, "fg", _v$6, _p$.o));
                  _v$7 !== _p$.i && (_p$.i = _$setProp3(_el$11, "onMouseUp", _v$7, _p$.i));
                  return _p$;
                }, {
                  e: undefined,
                  t: undefined,
                  a: undefined,
                  o: undefined,
                  i: undefined
                });
                return _el$0;
              })();
            }
          });
        }
      }), null);
      _$effect3((_p$) => {
        var _v$ = normalColor(), _v$2 = props.theme().text.muted;
        _v$ !== _p$.e && (_p$.e = _$setProp3(_el$4, "fg", _v$, _p$.e));
        _v$2 !== _p$.t && (_p$.t = _$setProp3(_el$7, "fg", _v$2, _p$.t));
        return _p$;
      }, {
        e: undefined,
        t: undefined
      });
      return _el$;
    }
  });
}

// src/components/skills-dialog.tsx
import { effect as _$effect4 } from "@opentui/solid";
import { memo as _$memo4 } from "@opentui/solid";
import { insert as _$insert4 } from "@opentui/solid";
import { createComponent as _$createComponent3 } from "@opentui/solid";
import { use as _$use } from "@opentui/solid";
import { createTextNode as _$createTextNode3 } from "@opentui/solid";
import { insertNode as _$insertNode3 } from "@opentui/solid";
import { setProp as _$setProp4 } from "@opentui/solid";
import { createElement as _$createElement4 } from "@opentui/solid";
import { CliRenderEvents } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/solid";
import { For as For3, Show as Show3, createEffect as createEffect2, createSignal as createSignal3, onCleanup as onCleanup2 } from "solid-js";
var OPTIONS = [{
  key: "switch",
  label: "Show sidebar",
  category: "Sidebar Display",
  values: ["off", "on"]
}, {
  key: "scope",
  label: "Display scope",
  category: "Sidebar Display",
  values: ["model", "registered", "loaded"],
  labels: ["model-visible", "registered", "loaded-only"]
}, {
  key: "token",
  label: "Token estimation",
  category: "Sidebar Display",
  values: ["listing", "load-delta", "loaded-total", "off"],
  labels: ["list entry", "load cost", "total cost", "off"]
}, {
  key: "state",
  label: "Header counts",
  category: "Sidebar Display",
  values: ["on", "off"]
}, {
  key: "preview",
  label: "Skill overview",
  category: "Mouse actions",
  values: ["left-click", "middle-click", "right-click", "off"]
}, {
  key: "mention",
  label: "Insert @mention",
  category: "Mouse actions",
  values: ["left-click", "middle-click", "right-click", "off"]
}];
function SkillsDialog(props) {
  const dims = useTerminalDimensions();
  const theme = () => props.ctx.theme.surface("dialog");
  const [selected, setSelected] = createSignal3(0);
  const [pending, setPending] = createSignal3({});
  const value = (key) => pending()[key] ?? props.settings()[key];
  const conflict = () => value("preview") !== "off" && value("preview") === value("mention");
  let scroll;
  const move = (delta) => setSelected((index) => (index + delta + OPTIONS.length) % OPTIONS.length);
  const change = (delta, option = OPTIONS[selected()]) => {
    const index = option.values.indexOf(value(option.key));
    const next = option.values[(index + delta + option.values.length) % option.values.length];
    if (option.key === "preview" || option.key === "mention") {
      const other = option.key === "preview" ? "mention" : "preview";
      if (next !== "off" && next === props.settings()[other]) {
        setPending({
          [option.key]: next
        });
        return;
      }
      setPending({});
    }
    props.onChange({
      [option.key]: next
    });
  };
  const close = () => {
    props.ctx.renderer.clearSelection();
    props.ctx.ui.dialog.clear();
  };
  props.ctx.keymap.layer(() => ({
    mode: "modal",
    priority: 10,
    commands: [{
      bind: "escape",
      run: close
    }, {
      bind: "up,ctrl+p",
      run: () => move(-1)
    }, {
      bind: "down,ctrl+n",
      run: () => move(1)
    }, {
      bind: "home",
      run: () => setSelected(0)
    }, {
      bind: "end",
      run: () => setSelected(OPTIONS.length - 1)
    }, {
      bind: "left",
      run: () => change(-1)
    }, {
      bind: "right,return",
      run: () => change(1)
    }]
  }));
  createEffect2(() => {
    const index = selected();
    const option = OPTIONS[index];
    dims().height;
    const reveal = () => {
      if (!scroll || scroll.isDestroyed)
        return;
      if (index === 0)
        scroll.scrollTo(0);
      else
        scroll.scrollChildIntoView(`skills-sider.${option.key}`);
    };
    props.ctx.renderer.once(CliRenderEvents.FRAME, reveal);
    props.ctx.renderer.requestRender();
    onCleanup2(() => props.ctx.renderer.off(CliRenderEvents.FRAME, reveal));
  });
  const click = (event, action) => {
    if (event.button !== 0)
      return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  return (() => {
    var _el$ = _$createElement4("box"), _el$2 = _$createElement4("box"), _el$3 = _$createElement4("text"), _el$4 = _$createElement4("b"), _el$6 = _$createElement4("text"), _el$8 = _$createElement4("scrollbox"), _el$9 = _$createElement4("box"), _el$0 = _$createElement4("text");
    _$insertNode3(_el$, _el$2);
    _$insertNode3(_el$, _el$8);
    _$insertNode3(_el$, _el$9);
    _$setProp4(_el$, "width", "100%");
    _$setProp4(_el$, "paddingBottom", 1);
    _$insertNode3(_el$2, _el$3);
    _$insertNode3(_el$2, _el$6);
    _$setProp4(_el$2, "flexDirection", "row");
    _$setProp4(_el$2, "paddingX", 4);
    _$setProp4(_el$2, "flexShrink", 0);
    _$insertNode3(_el$3, _el$4);
    _$insertNode3(_el$4, _$createTextNode3(`Skills Sidebar`));
    _$insertNode3(_el$6, _$createTextNode3(`esc`));
    _$setProp4(_el$6, "flexGrow", 1);
    _$setProp4(_el$6, "textAlign", "right");
    _$setProp4(_el$6, "onMouseUp", (event) => click(event, close));
    _$use((value2) => {
      scroll = value2;
      value2.verticalScrollBar.resetVisibilityControl();
      value2.horizontalScrollBar.resetVisibilityControl();
    }, _el$8);
    _$setProp4(_el$8, "id", "skills-sider.options");
    _$setProp4(_el$8, "flexGrow", 1);
    _$setProp4(_el$8, "minHeight", 0);
    _$setProp4(_el$8, "width", "100%");
    _$setProp4(_el$8, "paddingX", 1);
    _$setProp4(_el$8, "scrollX", false);
    _$insert4(_el$8, _$createComponent3(For3, {
      each: OPTIONS,
      children: (option, index) => {
        const active = () => selected() === index();
        const invalid = () => conflict() && (option.key === "preview" || option.key === "mention");
        return [_$createComponent3(Show3, {
          get when() {
            return index() === 0 || OPTIONS[index() - 1].category !== option.category;
          },
          get children() {
            var _el$1 = _$createElement4("box"), _el$10 = _$createElement4("text"), _el$11 = _$createElement4("b");
            _$insertNode3(_el$1, _el$10);
            _$setProp4(_el$1, "paddingLeft", 3);
            _$setProp4(_el$1, "flexShrink", 0);
            _$insertNode3(_el$10, _el$11);
            _$insert4(_el$11, () => option.category);
            _$effect4((_p$) => {
              var _v$7 = index() > 0 ? 1 : 0, _v$8 = theme().hue.accent[200];
              _v$7 !== _p$.e && (_p$.e = _$setProp4(_el$1, "paddingTop", _v$7, _p$.e));
              _v$8 !== _p$.t && (_p$.t = _$setProp4(_el$10, "fg", _v$8, _p$.t));
              return _p$;
            }, {
              e: undefined,
              t: undefined
            });
            return _el$1;
          }
        }), (() => {
          var _el$12 = _$createElement4("box"), _el$13 = _$createElement4("text"), _el$14 = _$createElement4("text");
          _$insertNode3(_el$12, _el$13);
          _$insertNode3(_el$12, _el$14);
          _$setProp4(_el$12, "width", "100%");
          _$setProp4(_el$12, "flexDirection", "row");
          _$setProp4(_el$12, "columnGap", 1);
          _$setProp4(_el$12, "paddingLeft", 3);
          _$setProp4(_el$12, "paddingRight", 2);
          _$setProp4(_el$12, "height", 1);
          _$setProp4(_el$12, "flexShrink", 0);
          _$setProp4(_el$12, "onMouseMove", () => setSelected(index()));
          _$setProp4(_el$12, "onMouseDown", (event) => click(event, () => setSelected(index())));
          _$setProp4(_el$12, "onMouseUp", (event) => click(event, () => {
            setSelected(index());
            change(1, option);
          }));
          _$setProp4(_el$13, "flexShrink", 0);
          _$insert4(_el$13, () => option.label ?? option.key);
          _$setProp4(_el$14, "flexGrow", 1);
          _$setProp4(_el$14, "minWidth", 0);
          _$setProp4(_el$14, "height", 1);
          _$setProp4(_el$14, "flexShrink", 1);
          _$setProp4(_el$14, "wrapMode", "none");
          _$setProp4(_el$14, "truncate", true);
          _$setProp4(_el$14, "textAlign", "right");
          _$insert4(_el$14, () => (option.labels ?? option.values)[option.values.indexOf(value(option.key))]);
          _$effect4((_p$) => {
            var _v$9 = `skills-sider.${option.key}`, _v$0 = active() ? theme().background.action.primary.focused : undefined, _v$1 = active() ? theme().text.action.primary.focused : theme().text.base, _v$10 = invalid() ? theme().text.feedback.error.base : active() ? theme().text.action.primary.focused : theme().text.muted;
            _v$9 !== _p$.e && (_p$.e = _$setProp4(_el$12, "id", _v$9, _p$.e));
            _v$0 !== _p$.t && (_p$.t = _$setProp4(_el$12, "backgroundColor", _v$0, _p$.t));
            _v$1 !== _p$.a && (_p$.a = _$setProp4(_el$13, "fg", _v$1, _p$.a));
            _v$10 !== _p$.o && (_p$.o = _$setProp4(_el$14, "fg", _v$10, _p$.o));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined,
            o: undefined
          });
          return _el$12;
        })()];
      }
    }));
    _$insertNode3(_el$9, _el$0);
    _$setProp4(_el$9, "paddingX", 4);
    _$setProp4(_el$9, "flexShrink", 0);
    _$setProp4(_el$0, "width", "100%");
    _$setProp4(_el$0, "height", 1);
    _$setProp4(_el$0, "wrapMode", "none");
    _$setProp4(_el$0, "truncate", true);
    _$insert4(_el$0, () => conflict() ? "Button conflict \xB7 change not saved" : "\u2191/\u2193 select \xB7 \u2190/\u2192 / enter change");
    _$effect4((_p$) => {
      var _v$ = Math.max(1, Math.min(17, dims().height - 4)), _v$2 = dims().height < 12 ? 0 : 1, _v$3 = theme().background.base, _v$4 = theme().text.base, _v$5 = theme().text.muted, _v$6 = conflict() ? theme().text.feedback.error.base : theme().text.muted;
      _v$ !== _p$.e && (_p$.e = _$setProp4(_el$, "height", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp4(_el$, "gap", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp4(_el$, "backgroundColor", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp4(_el$3, "fg", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp4(_el$6, "fg", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp4(_el$0, "fg", _v$6, _p$.n));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined
    });
    return _el$;
  })();
}

// src/open-link.ts
import { spawn } from "child_process";
function isHttpUrl(url) {
  return /^https?:\/\//i.test(url);
}
function resolveLinkToOpen(event, hasSelection, getLinkAt) {
  if (!event.modifiers?.ctrl || hasSelection())
    return null;
  const url = getLinkAt(event.x, event.y);
  return url !== null && isHttpUrl(url) ? url : null;
}
function openUrl(url) {
  const command = process.platform === "win32" ? "cmd" : process.platform === "darwin" ? "open" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  spawn(command, args, { detached: true, stdio: "ignore" }).unref();
}

// src/mcp-data.ts
var ACTIVE_TOOL_STATUSES = new Set(["running", "streaming", "pending"]);
var SETTLED_TOOL_STATUSES = new Set(["completed", "error", "failed"]);
var CODE_MODE_TOOL_NAME = "execute";
function mcpToolServerName(name, serverNames = []) {
  if (typeof name !== "string" || name.length === 0)
    return;
  if (name.startsWith("mcp__")) {
    const parts = name.split("__");
    if (parts[0] === "mcp" && parts[1] && parts[2])
      return parts[1];
  }
  let matched;
  for (const server of serverNames) {
    if (!server || !name.startsWith(`${server}_`) || name.length === server.length + 1)
      continue;
    if (matched === undefined || server.length > matched.length)
      matched = server;
  }
  return matched;
}
function codeModeMcpServerName(tool, serverNames) {
  if (typeof tool !== "string" || tool.length === 0)
    return;
  let matched;
  for (const server of serverNames) {
    if (!server || !tool.startsWith(`${server}.`) || tool.length === server.length + 1)
      continue;
    if (matched === undefined || server.length > matched.length)
      matched = server;
  }
  return matched;
}
function collectCodeModeMcpServers(metadata, parentStatus, active, serverNames, servers) {
  if (!metadata || typeof metadata !== "object")
    return;
  const toolCalls = metadata.toolCalls;
  if (!Array.isArray(toolCalls))
    return;
  for (const entry of toolCalls) {
    if (!entry || typeof entry !== "object")
      continue;
    const call = entry;
    const server = codeModeMcpServerName(call.tool, serverNames);
    if (!server)
      continue;
    const status = typeof call.status === "string" && call.status.length > 0 ? call.status : parentStatus;
    if (!status)
      continue;
    const matches2 = active ? ACTIVE_TOOL_STATUSES.has(status) : SETTLED_TOOL_STATUSES.has(status);
    if (!matches2)
      continue;
    servers.set(server, (servers.get(server) ?? 0) + 1);
  }
}
var SUBAGENT_TOOL_NAMES = new Set(["subagent", "task"]);
var SUBAGENT_SESSION_ID_TEXT = /\bsessionID\s*[:=]\s*["']?(ses_[A-Za-z0-9_-]+)/g;
function collectMcpServers(messages, active, serverNames) {
  const servers = new Map;
  const names = [...new Set(serverNames.filter((name) => typeof name === "string" && name.length > 0))].sort((a, b) => b.length - a.length);
  for (const message of messages) {
    const m = message;
    if (m?.type === "compaction" && m.status === "completed") {
      servers.clear();
      continue;
    }
    if (m?.type !== "assistant" || !Array.isArray(m.content))
      continue;
    for (const entry of m.content) {
      const part = entry;
      if (part?.type !== "tool" || !part.state)
        continue;
      const status = typeof part.state.status === "string" ? part.state.status : undefined;
      if (part.name === CODE_MODE_TOOL_NAME) {
        collectCodeModeMcpServers(part.state.metadata, status, active, names, servers);
        continue;
      }
      if (!status)
        continue;
      const matches2 = active ? ACTIVE_TOOL_STATUSES.has(status) : SETTLED_TOOL_STATUSES.has(status);
      if (!matches2)
        continue;
      const server = mcpToolServerName(part.name, names);
      if (server)
        servers.set(server, (servers.get(server) ?? 0) + 1);
    }
  }
  return servers;
}
function extractInvokingMcpCallCounts(messages, serverNames = []) {
  return collectMcpServers(messages, true, serverNames);
}
function extractUsedMcpCallCounts(messages, serverNames = []) {
  return collectMcpServers(messages, false, serverNames);
}
function aggregateMcpCallCounts(countsBySession) {
  const total = new Map;
  for (const counts of countsBySession) {
    if (!counts)
      continue;
    const entries = counts instanceof Map ? counts.entries() : counts;
    for (const [server, count] of entries) {
      if (typeof server !== "string" || !server || typeof count !== "number" || !(count > 0))
        continue;
      total.set(server, (total.get(server) ?? 0) + count);
    }
  }
  return total;
}
function extractSubagentSessionIDs(messages) {
  const sessionIDs = new Set;
  if (!Array.isArray(messages))
    return sessionIDs;
  for (const message of messages) {
    const m = message;
    if (!Array.isArray(m?.content))
      continue;
    for (const entry of m.content) {
      const part = entry;
      if (part?.type !== "tool" || !part.state)
        continue;
      if (typeof part.name !== "string" || !SUBAGENT_TOOL_NAMES.has(part.name.toLowerCase()))
        continue;
      const metadata = part.state.metadata;
      if (metadata && typeof metadata === "object") {
        const sessionID = metadata.sessionID;
        if (typeof sessionID === "string" && sessionID.trim().length > 0)
          sessionIDs.add(sessionID.trim());
      }
      const content = part.state.content;
      if (!Array.isArray(content))
        continue;
      for (const item of content) {
        const text = typeof item === "string" ? item : item?.text;
        if (typeof text !== "string")
          continue;
        for (const match of text.matchAll(SUBAGENT_SESSION_ID_TEXT)) {
          if (match[1])
            sessionIDs.add(match[1]);
        }
      }
    }
  }
  return sessionIDs;
}

// src/tui.tsx
var EMPTY_LOADED_SKILLS = new Set;
var EMPTY_INVOKING_SKILLS = new Set;
var EMPTY_MCP_SERVERS = new Set;
var EMPTY_DISMISSED_IDS = new Set;
var DESCENDANT_HISTORY_PAGE_SIZE = 200;
var DESCENDANT_HISTORY_MAX_PAGES = 5;
var MAX_DESCENDANT_SESSIONS = 200;
var definePlugin = (plugin) => plugin;
var locationKey = (location) => JSON.stringify([location.directory, location.workspaceID]);
function createMarkdownSyntax(theme, owner) {
  const markdown = theme.markdown;
  const bg = theme.surface("dialog").background.base;
  return SyntaxStyle.fromStyles({
    default: {
      fg: markdown.text,
      bg
    },
    "markup.heading": {
      fg: markdown.heading,
      bg,
      bold: true
    },
    "markup.strong": {
      fg: markdown.strong,
      bg,
      bold: true
    },
    "markup.italic": {
      fg: markdown.emphasis,
      bg,
      italic: true
    },
    "markup.list": {
      fg: markdown.listItem,
      bg
    },
    "markup.quote": {
      fg: markdown.blockQuote,
      bg,
      italic: true
    },
    "markup.raw": {
      fg: markdown.code,
      bg
    },
    "markup.link": {
      fg: markdown.link,
      bg,
      underline: true
    },
    "markup.link.url": {
      fg: markdown.link,
      bg,
      underline: true
    },
    "markup.link.label": {
      fg: markdown.linkText,
      bg,
      underline: true
    },
    "markup.strikethrough": {
      fg: theme.text.muted,
      bg,
      dim: true
    }
  }, owner);
}
function updateMarkdownCode(renderable, syntaxStyle) {
  if (renderable instanceof CodeRenderable) {
    renderable.wrapMode = "char";
    renderable.syntaxStyle = syntaxStyle;
  }
  for (const child of renderable.getChildren()) {
    if (isRenderable(child))
      updateMarkdownCode(child, syntaxStyle);
  }
}
function splitFrontmatter(raw) {
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(raw);
  if (!match)
    return {
      body: raw
    };
  return {
    frontmatter: match[1],
    body: raw.slice(match[0].length)
  };
}
function SkillPreviewDialog(props) {
  const dims = useTerminalDimensions2();
  props.ctx.keymap.layer(() => ({
    mode: "modal",
    priority: 10,
    commands: [{
      bind: "escape",
      run: () => {
        props.ctx.renderer.clearSelection();
        props.ctx.ui.dialog.clear();
      }
    }]
  }));
  const [separatorWidth, setSeparatorWidth] = createSignal4(0);
  const separator = () => {
    const label = " provided by plugin ";
    const dashes = Math.max(0, separatorWidth() - label.length);
    const right = Math.min(7, Math.floor(dashes / 2));
    return `${"-".repeat(dashes - right)}${label}${"-".repeat(right)}`;
  };
  let markdown;
  const scene = useRenderer();
  const syntaxStyle = createMemo3(() => createMarkdownSyntax(props.theme(), scene.nativeScene));
  createEffect3((previous) => {
    const style = syntaxStyle();
    if (markdown)
      updateMarkdownCode(markdown, style);
    previous?.destroy();
    return style;
  });
  onCleanup3(() => syntaxStyle().destroy());
  const background = () => props.theme().surface("dialog").background.base;
  const onPreviewMouseUp = (event) => {
    const url = resolveLinkToOpen(event, () => props.renderer.getSelection() !== null, props.renderer.getLinkAt);
    if (url === null)
      return;
    event.stopPropagation();
    openUrl(url);
  };
  let content;
  if (props.raw) {
    const {
      frontmatter,
      body
    } = splitFrontmatter(props.raw);
    content = frontmatter ? `${frontmatter}

${body.trim()}
` : props.raw;
  } else if (props.skill.description) {
    content = `> ${props.skill.description}

${props.skill.content}`;
  } else {
    content = props.skill.content;
  }
  const path = props.skill.path;
  const source = path || "-";
  const chars = [...content].length.toLocaleString("en-US");
  const tok = (mode) => {
    const tokens = estimateSkillTokens(props.skill, mode);
    return tokens === undefined ? "-" : `~${formatTokenCount(tokens)} tok`;
  };
  return (() => {
    var _el$ = _$createElement5("box"), _el$2 = _$createElement5("scrollbox"), _el$3 = _$createElement5("text"), _el$4 = _$createElement5("text"), _el$5 = _$createElement5("text"), _el$6 = _$createElement5("box"), _el$7 = _$createElement5("text"), _el$8 = _$createElement5("markdown");
    _$insertNode4(_el$, _el$2);
    _$setProp5(_el$, "flexDirection", "column");
    _$setProp5(_el$, "paddingBottom", 1);
    _$setProp5(_el$, "paddingLeft", 2);
    _$setProp5(_el$, "paddingRight", 2);
    _$setProp5(_el$, "width", "100%");
    _$insertNode4(_el$2, _el$3);
    _$insertNode4(_el$2, _el$4);
    _$insertNode4(_el$2, _el$5);
    _$insertNode4(_el$2, _el$6);
    _$insertNode4(_el$2, _el$8);
    _$use2((scrollbox) => {
      scrollbox.verticalScrollBar.resetVisibilityControl();
      scrollbox.horizontalScrollBar.resetVisibilityControl();
    }, _el$2);
    _$setProp5(_el$2, "width", "100%");
    _$setProp5(_el$2, "flexGrow", 1);
    _$setProp5(_el$2, "minHeight", 0);
    _$setProp5(_el$2, "paddingRight", 1);
    _$setProp5(_el$2, "scrollX", false);
    _$setProp5(_el$3, "width", "100%");
    _$setProp5(_el$3, "flexShrink", 0);
    _$setProp5(_el$3, "wrapMode", "char");
    _$insert5(_el$3, () => `id: ${props.skill.id}`);
    _$setProp5(_el$4, "width", "100%");
    _$setProp5(_el$4, "flexShrink", 0);
    _$setProp5(_el$4, "wrapMode", "char");
    _$insert5(_el$4, () => `stats: chars ${chars} \xB7 list entry ${tok("listing")} \xB7 load cost ${tok("load-delta")} \xB7 total cost ${tok("loaded-total")}`);
    _$setProp5(_el$5, "width", "100%");
    _$setProp5(_el$5, "flexShrink", 0);
    _$setProp5(_el$5, "wrapMode", "char");
    _$insert5(_el$5, `path: ${source}`);
    _$insertNode4(_el$6, _el$7);
    _$setProp5(_el$6, "id", "skills-preview.separator");
    _$setProp5(_el$6, "width", "100%");
    _$setProp5(_el$6, "flexShrink", 0);
    _$setProp5(_el$6, "marginBottom", 1);
    _$setProp5(_el$6, "onSizeChange", function() {
      setSeparatorWidth(this.width);
    });
    _$setProp5(_el$7, "width", "100%");
    _$setProp5(_el$7, "flexShrink", 0);
    _$setProp5(_el$7, "wrapMode", "char");
    _$use2((renderable) => {
      markdown = renderable;
      updateMarkdownCode(renderable, syntaxStyle());
    }, _el$8);
    _$setProp5(_el$8, "width", "100%");
    _$setProp5(_el$8, "content", content);
    _$setProp5(_el$8, "tableOptions", {
      wrapMode: "char"
    });
    _$setProp5(_el$8, "onMouseUp", onPreviewMouseUp);
    _$effect5((_p$) => {
      var _v$ = Math.max(1, dims().height - 4), _v$2 = background(), _v$3 = props.theme().text.muted, _v$4 = background(), _v$5 = TextAttributes.ITALIC, _v$6 = props.theme().text.muted, _v$7 = background(), _v$8 = TextAttributes.ITALIC, _v$9 = props.theme().text.muted, _v$0 = background(), _v$1 = TextAttributes.ITALIC, _v$10 = separator(), _v$11 = props.theme().text.muted, _v$12 = background(), _v$13 = TextAttributes.ITALIC, _v$14 = syntaxStyle(), _v$15 = props.theme().markdown.text, _v$16 = background();
      _v$ !== _p$.e && (_p$.e = _$setProp5(_el$, "height", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp5(_el$, "backgroundColor", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp5(_el$3, "fg", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp5(_el$3, "bg", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp5(_el$3, "attributes", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp5(_el$4, "fg", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp5(_el$4, "bg", _v$7, _p$.s));
      _v$8 !== _p$.h && (_p$.h = _$setProp5(_el$4, "attributes", _v$8, _p$.h));
      _v$9 !== _p$.r && (_p$.r = _$setProp5(_el$5, "fg", _v$9, _p$.r));
      _v$0 !== _p$.d && (_p$.d = _$setProp5(_el$5, "bg", _v$0, _p$.d));
      _v$1 !== _p$.l && (_p$.l = _$setProp5(_el$5, "attributes", _v$1, _p$.l));
      _v$10 !== _p$.u && (_p$.u = _$setProp5(_el$7, "content", _v$10, _p$.u));
      _v$11 !== _p$.c && (_p$.c = _$setProp5(_el$7, "fg", _v$11, _p$.c));
      _v$12 !== _p$.w && (_p$.w = _$setProp5(_el$7, "bg", _v$12, _p$.w));
      _v$13 !== _p$.m && (_p$.m = _$setProp5(_el$7, "attributes", _v$13, _p$.m));
      _v$14 !== _p$.f && (_p$.f = _$setProp5(_el$8, "syntaxStyle", _v$14, _p$.f));
      _v$15 !== _p$.y && (_p$.y = _$setProp5(_el$8, "fg", _v$15, _p$.y));
      _v$16 !== _p$.g && (_p$.g = _$setProp5(_el$8, "bg", _v$16, _p$.g));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined,
      n: undefined,
      s: undefined,
      h: undefined,
      r: undefined,
      d: undefined,
      l: undefined,
      u: undefined,
      c: undefined,
      w: undefined,
      m: undefined,
      f: undefined,
      y: undefined,
      g: undefined
    });
    return _el$;
  })();
}
var tui_default = definePlugin({
  id: "opencode-skills-mcp-tui",
  setup(ctx) {
    const [ui, mutateUI] = ctx.storage.memory("prefs", {
      initial: {
        collapsed: false,
        switch: "on",
        scope: "model",
        preview: "left-click",
        mention: "right-click",
        token: "off",
        state: "on"
      }
    });
    const normalizeSettings = (value) => ({
      switch: value.switch ?? "on",
      scope: value.scope ?? value.displayMode ?? "model",
      preview: value.preview ?? "left-click",
      mention: value.mention ?? "right-click",
      token: value.token === "metadata" ? "listing" : value.token === "instructions" ? "load-delta" : value.token ?? "off",
      state: value.state ?? "on"
    });
    const [prefs, mutatePrefs] = ctx.storage.store("settings", {
      initial: normalizeSettings(ui)
    });
    const settings = () => normalizeSettings(prefs);
    const changeSettings = (update) => {
      mutatePrefs((draft) => {
        const next = {
          ...normalizeSettings(draft),
          ...update
        };
        if (next.preview !== "off" && next.preview === next.mention)
          throw new Error("Mouse button conflict");
        Object.assign(draft, next);
      }).catch((error) => {
        if (disposed)
          return;
        ctx.ui.toast.show({
          variant: "error",
          title: "Skills Sidebar",
          message: `Failed to save skills sidebar settings: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000
        });
      });
    };
    const [loadedBySession, setLoadedBySession] = createSignal4(new Map);
    const [invokingBySession, setInvokingBySession] = createSignal4(new Map);
    const [invokingMcpBySession, setInvokingMcpBySession] = createSignal4(new Map);
    const [usedMcpBySession, setUsedMcpBySession] = createSignal4(new Map);
    const [dismissedSkillsBySession, setDismissedSkillsBySession] = createSignal4(new Map);
    const [dismissedMcpBySession, setDismissedMcpBySession] = createSignal4(new Map);
    const mcpUsedCountsBySession = new Map;
    const retryingMcpBySession = new Map;
    const knownParentBySession = new Map;
    const descendantHistoryBySession = new Map;
    const descendantHistoryPending = new Map;
    const descendantSyncRequested = new Set;
    const descendantHistoryRequested = new Set;
    const [descendantRevision, setDescendantRevision] = createSignal4(0);
    const bumpDescendantRevision = () => {
      if (!disposed)
        setDescendantRevision((revision) => revision + 1);
    };
    const [fileSamples, setFileSamples] = createSignal4(new Map);
    const sampling = new Map;
    const backfilled = new Set;
    const backfilling = new Map;
    const [refreshByLocation, setRefreshByLocation] = createSignal4(new Map);
    const compactionBySession = new Map;
    const deletedSessions = new Set;
    let disposed = false;
    let refreshID = 0;
    let initialRefreshTimer;
    let stopNativeSelection;
    const sampleKey = (skill, location) => `${locationKey(location)}\x00${skill.path}`;
    const clearFileSamples = (location) => {
      const prefix = `${locationKey(location)}\x00`;
      for (const [key, controller] of sampling) {
        if (!key.startsWith(prefix))
          continue;
        controller.abort();
        sampling.delete(key);
      }
      setFileSamples((current) => {
        const next = new Map([...current].filter(([key]) => !key.startsWith(prefix)));
        return next.size === current.size ? current : next;
      });
    };
    const ensureFileSamples = (skill, location, refresh = false) => {
      if (disposed || skill.name === undefined || !skill.path || !/(?:^|[\\/])SKILL\.md$/.test(skill.path))
        return;
      const key = sampleKey(skill, location);
      if (sampling.has(key) || !refresh && fileSamples().has(key))
        return;
      const controller = new AbortController;
      sampling.set(key, controller);
      loadSkillFileSamples(ctx, skill, location, AbortSignal.any([controller.signal, AbortSignal.timeout(5000)])).catch(() => {
        return;
      }).then((files) => {
        if (disposed || controller.signal.aborted || sampling.get(key) !== controller)
          return;
        setFileSamples((current) => new Map(current).set(key, files));
      }).finally(() => {
        if (sampling.get(key) === controller)
          sampling.delete(key);
      });
    };
    const markLoaded = (sessionID, skillID) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      setLoadedBySession((current) => {
        const loaded = current.get(sessionID);
        if (loaded?.has(skillID))
          return current;
        const next = new Map(current);
        next.set(sessionID, new Set(loaded).add(skillID));
        return next;
      });
    };
    const applyInvoking = (sessionID, invoking) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      setInvokingBySession((current) => {
        const previous = current.get(sessionID);
        if (previous && previous.size === invoking.size && [...invoking].every((id) => previous.has(id)))
          return current;
        const next = new Map(current);
        if (invoking.size === 0)
          next.delete(sessionID);
        else
          next.set(sessionID, invoking);
        return next;
      });
    };
    const applyInvokingMcp = (sessionID, invoking) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      setInvokingMcpBySession((current) => {
        const previous = current.get(sessionID);
        if (previous && previous.size === invoking.size && [...invoking].every((name) => previous.has(name)))
          return current;
        const next = new Map(current);
        if (invoking.size === 0)
          next.delete(sessionID);
        else
          next.set(sessionID, invoking);
        return next;
      });
    };
    const applyUsedMcp = (sessionID, used) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      setUsedMcpBySession((current) => {
        const previous = current.get(sessionID);
        if (previous && previous.size === used.size && [...used].every((name) => previous.has(name)))
          return current;
        const next = new Map(current);
        if (used.size === 0)
          next.delete(sessionID);
        else
          next.set(sessionID, used);
        return next;
      });
    };
    const resetInvoking = (sessionID) => {
      setInvokingBySession((current) => {
        if (!current.has(sessionID))
          return current;
        const next = new Map(current);
        next.delete(sessionID);
        return next;
      });
      setInvokingMcpBySession((current) => {
        if (!current.has(sessionID))
          return current;
        const next = new Map(current);
        next.delete(sessionID);
        return next;
      });
    };
    const dismissKey = (setter, sessionID, key) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      setter((current) => {
        const keys = current.get(sessionID);
        if (keys?.has(key))
          return current;
        const next = new Map(current);
        next.set(sessionID, new Set(keys).add(key));
        return next;
      });
    };
    const undismissKeys = (setter, sessionID, keysToRemove) => {
      const remove = new Set(keysToRemove);
      if (remove.size === 0)
        return;
      setter((current) => {
        const keys = current.get(sessionID);
        if (!keys)
          return current;
        const nextKeys = new Set(keys);
        let changed = false;
        for (const key of remove)
          if (nextKeys.delete(key))
            changed = true;
        if (!changed)
          return current;
        const next = new Map(current);
        if (nextKeys.size === 0)
          next.delete(sessionID);
        else
          next.set(sessionID, nextKeys);
        return next;
      });
    };
    const clearDismissedSession = (setter, sessionID) => {
      setter((current) => {
        if (!current.has(sessionID))
          return current;
        const next = new Map(current);
        next.delete(sessionID);
        return next;
      });
    };
    const resetDismissed = (sessionID) => {
      clearDismissedSession(setDismissedSkillsBySession, sessionID);
      clearDismissedSession(setDismissedMcpBySession, sessionID);
      mcpUsedCountsBySession.delete(sessionID);
    };
    const resetLoaded = (sessionID) => {
      backfilling.get(sessionID)?.abort();
      backfilling.delete(sessionID);
      backfilled.delete(sessionID);
      setLoadedBySession((current) => {
        if (!current.has(sessionID))
          return current;
        const next = new Map(current);
        next.delete(sessionID);
        return next;
      });
      setUsedMcpBySession((current) => {
        if (!current.has(sessionID))
          return current;
        const next = new Map(current);
        next.delete(sessionID);
        return next;
      });
      resetDismissed(sessionID);
    };
    const applyLoads = (sessionID, state) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      if (state.compactionID && state.compactionID !== compactionBySession.get(sessionID)) {
        compactionBySession.set(sessionID, state.compactionID);
        resetLoaded(sessionID);
      }
      for (const id of state.loaded)
        markLoaded(sessionID, id);
    };
    const ensureBackfill = (sessionID) => {
      if (disposed || deletedSessions.has(sessionID) || backfilled.has(sessionID) || backfilling.has(sessionID))
        return;
      const controller = new AbortController;
      backfilling.set(sessionID, controller);
      backfillLoadedSkills(ctx, sessionID, controller.signal).then((state) => {
        if (disposed || controller.signal.aborted || !state)
          return;
        backfilling.delete(sessionID);
        applyLoads(sessionID, state);
        applyLoads(sessionID, extractSkillLoadState(ctx.data.session.message.list(sessionID)));
        backfilled.add(sessionID);
      }).catch(() => {}).finally(() => {
        if (backfilling.get(sessionID) === controller)
          backfilling.delete(sessionID);
      });
    };
    const storedSessionMessages = (sessionID) => {
      try {
        const list = ctx.data.session?.message?.list;
        if (typeof list !== "function")
          return [];
        return list(sessionID) ?? [];
      } catch {
        return [];
      }
    };
    const mergeSessionHistory = (fetched, stored) => {
      if (!fetched || fetched.length === 0)
        return stored;
      if (stored.length === 0)
        return fetched;
      const storedIDs = new Set;
      for (const message of stored) {
        const id = message?.id;
        if (typeof id === "string" && id)
          storedIDs.add(id);
      }
      if (storedIDs.size === 0)
        return stored;
      let firstOverlap = -1;
      for (let index = 0;index < fetched.length; index++) {
        const id = fetched[index]?.id;
        if (typeof id === "string" && storedIDs.has(id)) {
          firstOverlap = index;
          break;
        }
      }
      const olderSource = firstOverlap >= 0 ? fetched.slice(0, firstOverlap) : fetched;
      const older = olderSource.filter((message) => {
        const id = message?.id;
        return typeof id === "string" && id.length > 0 && !storedIDs.has(id);
      });
      return older.length === 0 ? stored : [...older, ...stored];
    };
    const requestDescendantHistory = (sessionID) => {
      const controller = new AbortController;
      descendantHistoryPending.set(sessionID, controller);
      (async () => {
        let collectedAny = false;
        try {
          const collected = [];
          let cursor;
          let pages = 0;
          while (pages < DESCENDANT_HISTORY_MAX_PAGES && !controller.signal.aborted && !disposed && !deletedSessions.has(sessionID)) {
            const list = ctx.client?.message?.list;
            if (typeof list !== "function")
              break;
            const response = await list({
              sessionID,
              limit: DESCENDANT_HISTORY_PAGE_SIZE,
              ...cursor ? {
                cursor
              } : {
                order: "desc"
              }
            });
            if (controller.signal.aborted || disposed || deletedSessions.has(sessionID))
              return;
            const data = Array.isArray(response?.data) ? response.data : [];
            let cut = data.length;
            for (let index = 0;index < data.length; index++) {
              const entry = data[index];
              if (entry?.type === "compaction" && entry?.status === "completed") {
                cut = index;
                break;
              }
            }
            for (let index = 0;index < cut; index++)
              collected.push(data[index]);
            pages++;
            const hitCompaction = cut < data.length;
            const next = response?.cursor?.next;
            if (hitCompaction || typeof next !== "string" || !next)
              break;
            cursor = next;
          }
          if (controller.signal.aborted || disposed || deletedSessions.has(sessionID))
            return;
          if (collected.length > 0) {
            descendantHistoryBySession.set(sessionID, collected.slice().reverse());
            collectedAny = true;
          }
        } catch {} finally {
          if (descendantHistoryPending.get(sessionID) === controller)
            descendantHistoryPending.delete(sessionID);
          if (collectedAny && !disposed)
            bumpDescendantRevision();
        }
      })();
    };
    const ensureDescendantSession = (sessionID) => {
      if (disposed || deletedSessions.has(sessionID))
        return;
      if (!descendantSyncRequested.has(sessionID)) {
        descendantSyncRequested.add(sessionID);
        try {
          const message = ctx.data.session?.message;
          if (message && typeof message.invalidate === "function")
            message.invalidate(sessionID);
          if (message && typeof message.sync === "function") {
            const pending = message.sync(sessionID);
            if (pending && typeof pending.catch === "function") {
              pending.catch(() => {});
            }
          }
        } catch {}
      }
      if (!descendantHistoryRequested.has(sessionID)) {
        descendantHistoryRequested.add(sessionID);
        requestDescendantHistory(sessionID);
      }
    };
    const sessionInfo = (sessionID) => {
      try {
        return ctx.data.session?.get?.(sessionID);
      } catch {
        return;
      }
    };
    const knownParentID = (sessionID) => {
      const known = knownParentBySession.get(sessionID);
      if (typeof known === "string" && known.length > 0)
        return known;
      const parentID = sessionInfo(sessionID)?.parentID;
      return typeof parentID === "string" && parentID.length > 0 ? parentID : undefined;
    };
    const isStrictDescendant = (candidate, ancestor) => {
      if (candidate === ancestor)
        return false;
      const seen = new Set([candidate]);
      let current = knownParentID(candidate);
      while (current) {
        if (deletedSessions.has(current))
          return false;
        if (current === ancestor)
          return true;
        if (seen.has(current))
          return false;
        seen.add(current);
        current = knownParentID(current);
      }
      try {
        const root = ctx.data.session?.root?.(candidate);
        return typeof root === "string" && root === ancestor && !deletedSessions.has(candidate);
      } catch {
        return false;
      }
    };
    const directDescendantIDs = (sessionID, messages) => {
      const children = new Set;
      const add = (value) => {
        if (typeof value !== "string" || !value || value === sessionID || deletedSessions.has(value))
          return;
        children.add(value);
      };
      for (const id of extractSubagentSessionIDs(messages))
        add(id);
      for (const [child, parent] of knownParentBySession) {
        if (parent === sessionID)
          add(child);
      }
      let family = [];
      try {
        const fn = ctx.data.session?.family;
        if (typeof fn === "function") {
          const result = fn(sessionID);
          if (Array.isArray(result))
            family = result;
        }
      } catch {
        family = [];
      }
      for (const candidate of family) {
        if (typeof candidate !== "string" || candidate === sessionID || deletedSessions.has(candidate))
          continue;
        if (isStrictDescendant(candidate, sessionID))
          add(candidate);
      }
      return children;
    };
    const descendantMessages = (sessionID) => mergeSessionHistory(descendantHistoryBySession.get(sessionID), storedSessionMessages(sessionID));
    const collectDescendantIDs = (rootID, rootMessages) => {
      const result = [];
      const seen = new Set([rootID]);
      const queue = [{
        id: rootID,
        messages: rootMessages
      }];
      while (queue.length > 0 && result.length < MAX_DESCENDANT_SESSIONS) {
        const current = queue.shift();
        for (const childID of directDescendantIDs(current.id, current.messages)) {
          if (seen.has(childID))
            continue;
          seen.add(childID);
          result.push(childID);
          if (!knownParentID(childID))
            knownParentBySession.set(childID, current.id);
          if (result.length >= MAX_DESCENDANT_SESSIONS)
            break;
          queue.push({
            id: childID,
            messages: descendantMessages(childID)
          });
        }
      }
      return result;
    };
    const toggleCollapsed = () => {
      mutateUI((draft) => {
        draft.collapsed = !draft.collapsed;
      });
    };
    const renderSkillPreview = (skill, location) => {
      let raw;
      if (skill.path) {
        try {
          raw = readFileSync(skill.path, "utf8").replace(/\r\n/g, `
`);
        } catch {}
      }
      const previewSkill = createMemo3(() => ({
        ...skill,
        fileSamples: fileSamples().get(sampleKey(skill, location))
      }));
      return _$createComponent4(SkillPreviewDialog, {
        ctx,
        get skill() {
          return previewSkill();
        },
        raw,
        theme: () => ctx.theme,
        get renderer() {
          return ctx.renderer;
        }
      });
    };
    const openSkillPreview = (skill, location) => {
      ensureFileSamples(skill, location, true);
      ctx.renderer.clearSelection();
      ctx.ui.dialog.show(() => renderSkillPreview(skill, location));
      ctx.ui.dialog.set({
        size: "xlarge",
        centered: true
      });
    };
    const refreshSkills = async (location) => {
      if (disposed)
        return true;
      const requestID = ++refreshID;
      const key = locationKey(location);
      setRefreshByLocation((current) => new Map(current).set(key, {
        id: requestID
      }));
      try {
        const available = await loadAvailableSkills(ctx, location);
        if (disposed || refreshByLocation().get(key)?.id !== requestID)
          return true;
        return available.length > 0;
      } catch (error) {
        if (disposed || refreshByLocation().get(key)?.id !== requestID)
          return true;
        setRefreshByLocation((current) => new Map(current).set(key, {
          id: requestID,
          failure: {
            skills: ctx.data.location.skill.list(location),
            agents: ctx.data.location.agent.list(location)
          }
        }));
        if (requestID !== refreshID)
          return true;
        ctx.ui.toast.show({
          variant: "error",
          title: "Skills",
          message: `Failed to load skills: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000
        });
        return false;
      }
    };
    const initialLocation = ctx.location ?? ctx.data.location.default();
    refreshSkills(initialLocation).then((ready) => {
      if (ready || disposed || refreshID !== 1)
        return;
      initialRefreshTimer = setTimeout(() => {
        if (refreshID !== 1)
          return;
        ctx.data.location.skill.invalidate(initialLocation);
        refreshSkills(initialLocation);
      }, 250);
    });
    const unregisterSkillUpdated = ctx.data.on("skill.updated", (event) => {
      const location = event.location ?? initialLocation;
      clearFileSamples(location);
      refreshSkills(location);
    });
    const unregisterProjectUpdated = ctx.data.on("project.updated", () => {
      const location = ctx.location ?? ctx.data.location.default();
      clearFileSamples(location);
      refreshSkills(location);
    });
    const unregisterSkillActivated = ctx.data.on("session.skill.activated", (event) => {
      const sessionID = event.data.sessionID;
      if (disposed || deletedSessions.has(sessionID))
        return;
      ctx.data.session.message.invalidate(sessionID);
      ctx.data.session.message.sync(sessionID).catch(() => {});
    });
    const unregisterSessionCreated = ctx.data.on("session.created", (event) => {
      const sessionID = event?.data?.sessionID;
      const parentID = event?.data?.parentID;
      if (typeof sessionID !== "string" || !sessionID)
        return;
      if (typeof parentID === "string" && parentID) {
        knownParentBySession.set(sessionID, parentID);
      } else {
        const known = sessionInfo(sessionID)?.parentID;
        if (typeof known === "string" && known)
          knownParentBySession.set(sessionID, known);
      }
      bumpDescendantRevision();
    });
    const unregisterDescendantEvents = ["session.tool.input.started", "session.tool.input.ended", "session.tool.called", "session.tool.progress", "session.tool.success", "session.tool.failed", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted"].map((type) => ctx.data.on(type, () => {
      bumpDescendantRevision();
    }));
    const unregisterSessionDeleted = ctx.data.on("session.deleted", (event) => {
      const sessionID = event.data.sessionID;
      deletedSessions.add(sessionID);
      knownParentBySession.delete(sessionID);
      descendantHistoryPending.get(sessionID)?.abort();
      descendantHistoryPending.delete(sessionID);
      descendantHistoryBySession.delete(sessionID);
      descendantSyncRequested.delete(sessionID);
      descendantHistoryRequested.delete(sessionID);
      resetLoaded(sessionID);
      resetInvoking(sessionID);
      compactionBySession.delete(sessionID);
      bumpDescendantRevision();
    });
    const unregisterCompactionEnded = ctx.data.on("session.compaction.ended", (event) => {
      const sessionID = event.data.sessionID;
      if (disposed || deletedSessions.has(sessionID))
        return;
      const state = extractSkillLoadState(ctx.data.session.message.list(sessionID));
      if (state.compactionID)
        applyLoads(sessionID, state);
      else
        resetLoaded(sessionID);
      ensureBackfill(sessionID);
      bumpDescendantRevision();
    });
    const skillsView = (sessionID, mode, loaded) => {
      const current = sessionID ? ctx.data.session.get(sessionID) : undefined;
      const empty = {
        skills: [],
        modelVisibleCount: 0,
        registeredCount: 0,
        emptyMessage: "Loading skills\u2026"
      };
      if (disposed || sessionID && !current)
        return empty;
      const location = current?.location ?? ctx.location ?? ctx.data.location.default();
      const registered = ctx.data.location.skill.list(location);
      const agents = ctx.data.location.agent.list(location);
      const failure = refreshByLocation().get(locationKey(location))?.failure;
      const failed = failure && (registered === undefined || agents === undefined || registered === failure.skills && agents === failure.agents);
      const emptyMessage = failed ? "Failed to load skills" : "Loading skills\u2026";
      if (registered === undefined || mode === "model" && agents === undefined)
        return {
          ...empty,
          emptyMessage
        };
      const agent = current?.agent === undefined ? agents?.[0] : agents?.find((item) => item.id === current.agent);
      if (!agent && mode === "model")
        return {
          ...empty,
          emptyMessage: failed ? emptyMessage : `Agent unavailable${current?.agent === undefined ? "" : `: ${current.agent}`}`
        };
      const permissions = [...agent?.permissions ?? [], ...current?.permissions ?? []];
      return {
        skills: toSummaries(registered, permissions, loaded, mode).map((skill) => {
          const files = fileSamples().get(sampleKey(skill, location));
          return files === undefined ? skill : {
            ...skill,
            fileSamples: files
          };
        }),
        modelVisibleCount: agent ? toSummaries(registered, permissions).length : 0,
        registeredCount: toSummaries(registered, [], undefined, "registered").length,
        emptyMessage: failed ? emptyMessage : mode === "loaded" ? "No skills loaded" : mode === "registered" || registered.length === 0 ? "No skills registered" : "No model-visible skills"
      };
    };
    const insertSkill = (skill, location) => {
      if (disposed)
        return;
      const registered = ctx.data.location.skill.list(location);
      const index = registered?.findIndex((entry) => entry.id === skill.id) ?? -1;
      const warn = (message) => ctx.ui.toast.show({
        title: "Skills",
        variant: "warning",
        message
      });
      if (!registered || index < 0)
        return warn("Skill is no longer registered");
      const ids = registered.map((entry) => entry.id);
      const route = JSON.stringify(ctx.ui.router.current());
      stopNativeSelection?.();
      let prompt;
      let active = true;
      let releaseFrame;
      const gate = new Promise((resolve) => {
        releaseFrame = resolve;
      });
      const beforeFrame = () => gate;
      const ready = () => {
        if (!active || disposed)
          return;
        const currentRoute = ctx.ui.router.current();
        const currentLocation = currentRoute.type === "session" ? ctx.data.session.get(currentRoute.sessionID)?.location : ctx.location ?? ctx.data.location.default();
        if (JSON.stringify(currentRoute) !== route || !currentLocation || locationKey(currentLocation) !== locationKey(location)) {
          stopNativeSelection?.();
          return warn("Session changed; try again");
        }
        const editor = ctx.renderer.currentFocusedEditor;
        if (!prompt) {
          const traits = editor?.traits;
          if (traits?.owner !== "opencode" || traits.role !== "prompt")
            return;
          if (traits.status === "SHELL") {
            stopNativeSelection?.();
            return warn("Prompt busy; try again");
          }
          if (!ctx.keymap.commands().some((command) => command.id === "prompt.skills"))
            return;
          prompt = editor;
          ctx.renderer.setFrameCallback(beforeFrame);
          ctx.keymap.dispatch("prompt.skills");
          return;
        }
        if (editor === prompt) {
          stopNativeSelection?.();
          return;
        }
        if (!(editor instanceof InputRenderable) || editor.traits.status !== "FILTER")
          return;
        stopNativeSelection?.();
        const current = ctx.data.location.skill.list(location);
        if (disposed || prompt.isDestroyed || !current || current.length !== ids.length || current.some((entry, i) => entry.id !== ids[i])) {
          if (!disposed)
            warn("Skills changed; pick the skill again");
          return;
        }
        ctx.keymap.dispatch("dialog.select.home");
        for (let i = 0;i < index; i++)
          ctx.keymap.dispatch("dialog.select.next");
        ctx.keymap.dispatch("dialog.select.submit");
      };
      const timer = setTimeout(() => {
        stopNativeSelection?.();
        if (!disposed)
          warn("Skill picker unavailable; close and try again");
      }, 5000);
      stopNativeSelection = () => {
        active = false;
        clearTimeout(timer);
        ctx.renderer.off(CliRenderEvents2.FOCUSED_EDITOR, ready);
        ctx.renderer.removeFrameCallback(beforeFrame);
        releaseFrame();
        stopNativeSelection = undefined;
      };
      ctx.renderer.on(CliRenderEvents2.FOCUSED_EDITOR, ready);
      ctx.ui.dialog.clear();
      queueMicrotask(ready);
    };
    const openSettings = () => {
      if (disposed)
        return;
      stopNativeSelection?.();
      ctx.renderer.clearSelection();
      ctx.ui.dialog.show(() => _$createComponent4(SkillsDialog, {
        ctx,
        settings,
        onChange: changeSettings
      }));
      ctx.ui.dialog.set({
        size: "medium",
        centered: true
      });
    };
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [{
        id: "opencode-skills-mcp-tui.sider",
        title: "Skills Sidebar",
        description: "Configure the skills sidebar",
        group: "Skills",
        palette: true,
        slash: {
          name: "skills-sidebar"
        },
        run: openSettings
      }]
    }));
    const unregisterSlot = ctx.ui.slot({
      prepend: "sidebar.content",
      render: (input) => {
        const session = createMemo3(() => ctx.data.session.get(input.sessionID));
        createEffect3(() => {
          const location = session()?.location;
          if (!location || disposed)
            return;
          refreshSkills({
            directory: location.directory,
            workspaceID: location.workspaceID
          });
        });
        const panel = createMemo3(() => skillsView(input.sessionID, settings().scope, loadedBySession().get(input.sessionID) ?? EMPTY_LOADED_SKILLS));
        const mcpServers = createMemo3(() => ctx.data.location.mcp?.server?.list(session()?.location) ?? []);
        createEffect3(() => {
          const location = session()?.location;
          const token = settings().token;
          if (!location || disposed || settings().switch !== "on" || token !== "load-delta" && token !== "loaded-total")
            return;
          for (const skill of panel().skills)
            ensureFileSamples(skill, location);
        });
        createEffect3(() => {
          const messages = ctx.data.session.message.list(input.sessionID);
          descendantRevision();
          const serverNames = mcpServers().map((server) => server.name);
          const invokingSkills = extractInvokingSkillIDs(messages);
          applyLoads(input.sessionID, extractSkillLoadState(messages));
          applyInvoking(input.sessionID, invokingSkills);
          undismissKeys(setDismissedSkillsBySession, input.sessionID, invokingSkills);
          const descendantIDs = collectDescendantIDs(input.sessionID, messages);
          for (const descendantID of descendantIDs)
            ensureDescendantSession(descendantID);
          const aggregatedInvokingSkills = new Set(invokingSkills);
          const invokingCountsBySession = [extractInvokingMcpCallCounts(messages, serverNames)];
          const usedCountsBySession = [extractUsedMcpCallCounts(messages, serverNames)];
          for (const descendantID of descendantIDs) {
            const childMessages = descendantMessages(descendantID);
            applyLoads(input.sessionID, {
              loaded: extractSkillLoadState(childMessages).loaded
            });
            for (const id of extractInvokingSkillIDs(childMessages))
              aggregatedInvokingSkills.add(id);
            invokingCountsBySession.push(extractInvokingMcpCallCounts(childMessages, serverNames));
            usedCountsBySession.push(extractUsedMcpCallCounts(childMessages, serverNames));
          }
          if (aggregatedInvokingSkills.size !== invokingSkills.size) {
            applyInvoking(input.sessionID, aggregatedInvokingSkills);
            undismissKeys(setDismissedSkillsBySession, input.sessionID, aggregatedInvokingSkills);
          }
          const invokingMcp = new Set(aggregateMcpCallCounts(invokingCountsBySession).keys());
          applyInvokingMcp(input.sessionID, invokingMcp);
          undismissKeys(setDismissedMcpBySession, input.sessionID, invokingMcp);
          const usedCounts = aggregateMcpCallCounts(usedCountsBySession);
          applyUsedMcp(input.sessionID, new Set(usedCounts.keys()));
          const previousCounts = mcpUsedCountsBySession.get(input.sessionID);
          const newlySettled = [];
          for (const [name, count] of usedCounts) {
            if (count > (previousCounts?.get(name) ?? 0))
              newlySettled.push(name);
          }
          if (usedCounts.size === 0)
            mcpUsedCountsBySession.delete(input.sessionID);
          else
            mcpUsedCountsBySession.set(input.sessionID, new Map(usedCounts));
          if (newlySettled.length > 0)
            undismissKeys(setDismissedMcpBySession, input.sessionID, newlySettled);
          ensureBackfill(input.sessionID);
        });
        return (() => {
          var _el$9 = _$createElement5("box");
          _$setProp5(_el$9, "flexDirection", "column");
          _$setProp5(_el$9, "gap", 1);
          _$insert5(_el$9, _$createComponent4(Show4, {
            get when() {
              return mcpServers().length > 0;
            },
            get children() {
              return _$createComponent4(McpPanel, {
                ctx,
                servers: mcpServers,
                invoking: () => invokingMcpBySession().get(input.sessionID) ?? EMPTY_MCP_SERVERS,
                used: () => usedMcpBySession().get(input.sessionID) ?? EMPTY_MCP_SERVERS,
                dismissed: () => dismissedMcpBySession().get(input.sessionID) ?? EMPTY_DISMISSED_IDS,
                onServerClick: (server) => {
                  const sessionID = input.sessionID;
                  const used = usedMcpBySession().get(sessionID)?.has(server.name) ?? false;
                  const invoking = invokingMcpBySession().get(sessionID)?.has(server.name) ?? false;
                  const dismissed = dismissedMcpBySession().get(sessionID)?.has(server.name) ?? false;
                  if (used && !invoking && !dismissed)
                    dismissKey(setDismissedMcpBySession, sessionID, server.name);
                },
                onManageServers: () => {
                  if (disposed)
                    return;
                  ctx.keymap.dispatch("mcp.list");
                },
                onServerRetry: (server) => {
                  if (disposed || server.status.status !== "failed" && server.status.status !== "disabled")
                    return;
                  const sessionID = input.sessionID;
                  const location = session()?.location;
                  if (!location)
                    return;
                  let retrying = retryingMcpBySession.get(sessionID);
                  if (!retrying) {
                    retrying = new Set;
                    retryingMcpBySession.set(sessionID, retrying);
                  }
                  if (retrying.has(server.name))
                    return;
                  retrying.add(server.name);
                  ctx.client.mcp.connect({
                    server: server.name,
                    location: {
                      directory: location.directory
                    }
                  }).catch((error) => {
                    if (disposed)
                      return;
                    ctx.ui.toast.show({
                      variant: "error",
                      title: "MCP",
                      message: `Failed to reconnect MCP server ${server.name}: ${error instanceof Error ? error.message : String(error)}`,
                      duration: 5000
                    });
                  }).finally(() => {
                    const active = retryingMcpBySession.get(sessionID);
                    active?.delete(server.name);
                    if (active && active.size === 0)
                      retryingMcpBySession.delete(sessionID);
                  });
                },
                theme: () => ctx.theme,
                themeMode: () => ctx.themeMode
              });
            }
          }), null);
          _$insert5(_el$9, _$createComponent4(Show4, {
            get when() {
              return settings().switch === "on";
            },
            get children() {
              return _$createComponent4(SkillsPanel, {
                skills: () => panel().skills,
                modelVisibleCount: () => panel().modelVisibleCount,
                registeredCount: () => panel().registeredCount,
                scope: () => settings().scope,
                showState: () => settings().state === "on",
                tokenMode: () => settings().token,
                emptyMessage: () => panel().emptyMessage,
                loadedIDs: () => loadedBySession().get(input.sessionID) ?? EMPTY_LOADED_SKILLS,
                invokingIDs: () => invokingBySession().get(input.sessionID) ?? EMPTY_INVOKING_SKILLS,
                dismissedIDs: () => dismissedSkillsBySession().get(input.sessionID) ?? EMPTY_DISMISSED_IDS,
                theme: () => ctx.theme,
                themeMode: () => ctx.themeMode,
                collapsed: () => ui.collapsed,
                onToggle: toggleCollapsed,
                onSkillClick: (skill, button) => {
                  const sessionID = input.sessionID;
                  const loaded = loadedBySession().get(sessionID)?.has(skill.id) ?? false;
                  const invoking = invokingBySession().get(sessionID)?.has(skill.id) ?? false;
                  const dismissed = dismissedSkillsBySession().get(sessionID)?.has(skill.id) ?? false;
                  if (loaded && !invoking && !dismissed)
                    dismissKey(setDismissedSkillsBySession, sessionID, skill.id);
                  const click = ["left-click", "middle-click", "right-click"][button];
                  if (settings().mention === click) {
                    const location = session()?.location;
                    if (location)
                      insertSkill(skill, location);
                  } else if (settings().preview === click) {
                    openSkillPreview(skill, session()?.location ?? ctx.location ?? ctx.data.location.default());
                  }
                }
              });
            }
          }), null);
          return _el$9;
        })();
      }
    });
    return () => {
      disposed = true;
      stopNativeSelection?.();
      if (initialRefreshTimer !== undefined)
        clearTimeout(initialRefreshTimer);
      for (const controller of backfilling.values())
        controller.abort();
      backfilling.clear();
      for (const controller of sampling.values())
        controller.abort();
      sampling.clear();
      for (const controller of descendantHistoryPending.values())
        controller.abort();
      descendantHistoryPending.clear();
      unregisterSlot();
      unregisterSkillUpdated();
      unregisterProjectUpdated();
      unregisterSkillActivated();
      unregisterSessionCreated();
      for (const unregister of unregisterDescendantEvents)
        unregister();
      unregisterSessionDeleted();
      unregisterCompactionEnded();
    };
  }
});
export {
  tui_default as default
};
