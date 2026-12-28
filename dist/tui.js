// @bun
// src/tui.tsx
import { createComponent as _$createComponent5 } from "@opentui/solid";
import { effect as _$effect6 } from "@opentui/solid";
import { insertNode as _$insertNode5 } from "@opentui/solid";
import { insert as _$insert6 } from "@opentui/solid";
import { use as _$use2 } from "@opentui/solid";
import { setProp as _$setProp6 } from "@opentui/solid";
import { createElement as _$createElement6 } from "@opentui/solid";
import { readFileSync } from "fs";
import { homedir as homedir4 } from "os";
import { basename as basename2, dirname as dirname3 } from "path";
import { CliRenderEvents as CliRenderEvents2, CodeRenderable, InputRenderable, SyntaxStyle, TextAttributes as TextAttributes2, isRenderable } from "@opentui/core";
import { createEffect as createEffect5, createMemo as createMemo4, createRoot, createSignal as createSignal5, onCleanup as onCleanup5 } from "solid-js";
import { useTerminalDimensions as useTerminalDimensions2, useRenderer } from "@opentui/solid";

// src/components/skills-mcp-bar.tsx
import { createComponent as _$createComponent3 } from "@opentui/solid";
import { effect as _$effect4 } from "@opentui/solid";
import { createTextNode as _$createTextNode2 } from "@opentui/solid";
import { insertNode as _$insertNode3 } from "@opentui/solid";
import { insert as _$insert4 } from "@opentui/solid";
import { memo as _$memo3 } from "@opentui/solid";
import { setProp as _$setProp4 } from "@opentui/solid";
import { createElement as _$createElement4 } from "@opentui/solid";
import { Show as Show3, createEffect as createEffect3, createMemo as createMemo2, createSignal as createSignal3, onCleanup as onCleanup3 } from "solid-js";
import { RGBA as RGBA3, TextAttributes } from "@opentui/core";

// src/color-utils.ts
import { RGBA } from "@opentui/core";
var clamp01 = (value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
function mixRgba(bg, fg, fgWeight) {
  const weight = clamp01(fgWeight);
  const inverse = 1 - weight;
  return RGBA.fromValues(bg.r * inverse + fg.r * weight, bg.g * inverse + fg.g * weight, bg.b * inverse + fg.b * weight, bg.a * inverse + fg.a * weight);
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
      return () => _c$() ? SPINNER_FRAMES[frame()] : props.idle ?? "\u2022";
    })());
    _$effect((_$p) => _$setProp(_el$, "fg", props.active() ? props.color() : used() ? USED_COLOR : props.color(), _$p));
    return _el$;
  })();
}

// src/components/breathing.ts
import { createEffect as createEffect2, createSignal as createSignal2, onCleanup as onCleanup2 } from "solid-js";
import { RGBA as RGBA2, Timeline } from "@opentui/core";
var BREATHING_PERIOD_MS = 1400;
var BREATHING_INTERVAL_MS = 55;
var BREATHING_MIN_ACTIVE_MS = 1500;
var EASE_IN_OUT_SINE = "inOutSine";
var TRANSITION_DURATION_MS = 260;
var TRANSITION_INTERVAL_MS = 16;
var clamp012 = (value) => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
function mixRgb(base, highlight, weight) {
  const inverse = 1 - weight;
  return RGBA2.fromValues(base.r * inverse + highlight.r * weight, base.g * inverse + highlight.g * weight, base.b * inverse + highlight.b * weight, base.a);
}
function useMinimumActive(active, minMs = BREATHING_MIN_ACTIVE_MS) {
  const [held, setHeld] = createSignal2(false);
  let timer;
  const clear = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };
  createEffect2(() => {
    const nowActive = active();
    clear();
    if (nowActive) {
      setHeld(true);
      return;
    }
    if (!held())
      return;
    timer = setTimeout(() => {
      timer = undefined;
      setHeld(false);
    }, minMs);
  });
  onCleanup2(clear);
  return held;
}
function useBreathingWeight(active) {
  const [weight, setWeight] = createSignal2(0);
  const target = { value: 0 };
  const timeline = new Timeline({ duration: BREATHING_PERIOD_MS, loop: true, autoplay: false });
  timeline.add(target, {
    value: 1,
    duration: BREATHING_PERIOD_MS / 2,
    ease: EASE_IN_OUT_SINE,
    alternate: true,
    loop: true,
    onUpdate: () => setWeight(target.value)
  });
  let timer;
  let last = 0;
  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  createEffect2(() => {
    stop();
    if (active()) {
      target.value = 0;
      setWeight(0);
      timeline.restart();
      last = performance.now();
      timer = setInterval(() => {
        const now = performance.now();
        timeline.update(Math.max(0, now - last));
        last = now;
      }, BREATHING_INTERVAL_MS);
      return;
    }
    timeline.pause();
    target.value = 0;
    setWeight(0);
  });
  onCleanup2(stop);
  return weight;
}
function useEasedProgress(trigger, duration = TRANSITION_DURATION_MS) {
  const [progress, setProgress] = createSignal2(1);
  const target = { value: 1 };
  let timer;
  const stop = () => {
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };
  const timeline = new Timeline({ duration, loop: false, autoplay: false });
  timeline.add(target, {
    value: 1,
    duration,
    ease: EASE_IN_OUT_SINE,
    onUpdate: () => setProgress(clamp012(target.value)),
    onComplete: () => {
      setProgress(1);
      stop();
    }
  });
  let last = 0;
  let mounted = false;
  createEffect2(() => {
    trigger();
    stop();
    if (!mounted) {
      mounted = true;
      target.value = 1;
      setProgress(1);
      return;
    }
    target.value = 0;
    setProgress(0);
    timeline.restart();
    last = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      timeline.update(Math.max(0, now - last));
      last = now;
      if (timeline.isComplete) {
        setProgress(1);
        stop();
      }
    }, TRANSITION_INTERVAL_MS);
  });
  onCleanup2(stop);
  return progress;
}

// src/components/mcp-panel.tsx
import { effect as _$effect2 } from "@opentui/solid";
import { createTextNode as _$createTextNode } from "@opentui/solid";
import { insertNode as _$insertNode } from "@opentui/solid";
import { insert as _$insert2 } from "@opentui/solid";
import { createComponent as _$createComponent } from "@opentui/solid";
import { setProp as _$setProp2 } from "@opentui/solid";
import { createElement as _$createElement2 } from "@opentui/solid";
import { For, Show } from "solid-js";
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
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff";
  const activeColor = () => props.theme().text.feedback.success.base ?? "#22c55e";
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
  return (() => {
    var _el$ = _$createElement2("box");
    _$setProp2(_el$, "flexDirection", "column");
    _$setProp2(_el$, "width", "100%");
    _$insert2(_el$, _$createComponent(Show, {
      get when() {
        return props.servers().length > 0;
      },
      get fallback() {
        return (() => {
          var _el$2 = _$createElement2("text");
          _$insertNode(_el$2, _$createTextNode(`No MCP servers configured`));
          _$setProp2(_el$2, "id", "mcp-panel.empty");
          _$setProp2(_el$2, "width", "100%");
          _$setProp2(_el$2, "height", 1);
          _$setProp2(_el$2, "wrapMode", "none");
          _$setProp2(_el$2, "truncate", true);
          _$effect2((_$p) => _$setProp2(_el$2, "fg", props.theme().text.muted, _$p));
          return _el$2;
        })();
      },
      get children() {
        return _$createComponent(For, {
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
              var _el$4 = _$createElement2("box"), _el$5 = _$createElement2("text"), _el$6 = _$createElement2("b"), _el$7 = _$createElement2("text");
              _$insertNode(_el$4, _el$5);
              _$insertNode(_el$4, _el$7);
              _$setProp2(_el$4, "width", "100%");
              _$setProp2(_el$4, "flexDirection", "row");
              _$setProp2(_el$4, "gap", 1);
              _$setProp2(_el$4, "minWidth", 0);
              _$setProp2(_el$4, "onMouseUp", (event) => {
                if (event.button !== 0 && event.button !== 1 && event.button !== 2)
                  return;
                event.preventDefault();
                event.stopPropagation();
                props.onServerClick(server);
              });
              _$insert2(_el$4, _$createComponent(ActivityIndicator, {
                active: invoking,
                used,
                color: () => invoking() ? activeColor() : dotColor(server)
              }), _el$5);
              _$insertNode(_el$5, _el$6);
              _$setProp2(_el$5, "flexGrow", 1);
              _$setProp2(_el$5, "minWidth", 0);
              _$setProp2(_el$5, "height", 1);
              _$setProp2(_el$5, "flexShrink", 1);
              _$setProp2(_el$5, "wrapMode", "none");
              _$setProp2(_el$5, "truncate", true);
              _$insert2(_el$6, () => server.name);
              _$setProp2(_el$7, "wrapMode", "none");
              _$setProp2(_el$7, "flexShrink", 0);
              _$insert2(_el$7, _$createComponent(Show, {
                get when() {
                  return retryable();
                },
                get fallback() {
                  return statusLabel(server.status.status);
                },
                get children() {
                  var _el$8 = _$createElement2("u");
                  _$insert2(_el$8, () => statusLabel(server.status.status));
                  return _el$8;
                }
              }));
              _$effect2((_p$) => {
                var _v$ = `mcp-panel.${server.name}`, _v$2 = nameColor(server), _v$3 = `mcp-panel.${server.name}.status`, _v$4 = statusColor(server.status.status), _v$5 = retryable() ? retry : undefined;
                _v$ !== _p$.e && (_p$.e = _$setProp2(_el$4, "id", _v$, _p$.e));
                _v$2 !== _p$.t && (_p$.t = _$setProp2(_el$5, "fg", _v$2, _p$.t));
                _v$3 !== _p$.a && (_p$.a = _$setProp2(_el$7, "id", _v$3, _p$.a));
                _v$4 !== _p$.o && (_p$.o = _$setProp2(_el$7, "fg", _v$4, _p$.o));
                _v$5 !== _p$.i && (_p$.i = _$setProp2(_el$7, "onMouseUp", _v$5, _p$.i));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined,
                o: undefined,
                i: undefined
              });
              return _el$4;
            })();
          }
        });
      }
    }));
    return _el$;
  })();
}

// src/components/skills-panel.tsx
import { effect as _$effect3 } from "@opentui/solid";
import { insertNode as _$insertNode2 } from "@opentui/solid";
import { insert as _$insert3 } from "@opentui/solid";
import { memo as _$memo2 } from "@opentui/solid";
import { createComponent as _$createComponent2 } from "@opentui/solid";
import { setProp as _$setProp3 } from "@opentui/solid";
import { createElement as _$createElement3 } from "@opentui/solid";
import { For as For2, Show as Show2, createMemo } from "solid-js";
import { homedir as homedir2 } from "os";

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
  let start = -1;
  for (let index = list.length - 1;index >= 0; index--) {
    if (list[index]?.type === "user") {
      start = index;
      break;
    }
  }
  if (start < 0)
    return new Set;
  let active = false;
  for (let index = list.length - 1;index >= 0; index--) {
    const type = list[index]?.type;
    if (type === "idle")
      break;
    if (type === "assistant") {
      active = true;
      break;
    }
  }
  if (!active)
    return new Set;
  const ids = new Set;
  for (let index = start;index < list.length; index++) {
    if (list[index]?.type === "idle") {
      ids.clear();
      continue;
    }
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

// src/skill-source.ts
import { realpathSync } from "fs";
import { homedir } from "os";
import { posix as posix2, win32 as win322, default as path } from "path";
var MAX_ANCESTOR_STEPS = 64;
var pathFor2 = (p) => /^(?:[a-z]:[\\/]|\\\\)/i.test(p) ? win322 : posix2;
var isHostWindows = process.platform === "win32";
var normCase = (p) => isHostWindows ? p.toLowerCase() : p;
var nativeRealpathSync = realpathSync.native;
function canonicalPathSync(p) {
  if (!p)
    return "";
  try {
    return nativeRealpathSync(p);
  } catch {}
  const segments = [];
  let current = path.resolve(p);
  for (let step = 0;step < MAX_ANCESTOR_STEPS; step++) {
    try {
      const realAncestor = nativeRealpathSync(current);
      return segments.length > 0 ? path.join(realAncestor, ...segments) : realAncestor;
    } catch {
      const parent = path.dirname(current);
      if (parent === current)
        break;
      segments.unshift(path.basename(current));
      current = parent;
    }
  }
  return path.resolve(p);
}
function isSamePath(a, b) {
  return normCase(path.resolve(a)) === normCase(path.resolve(b));
}
function isSameCanonicalPath(a, b) {
  if (!a || !b)
    return false;
  const first = canonicalPathSync(a);
  const second = canonicalPathSync(b);
  if (!first || !second)
    return false;
  return isSamePath(first, second);
}
function sourceRootsFor(workspaceDir, homeDir) {
  const home = homeDir ?? homedir();
  const projectSkillsRoot = workspaceDir ? canonicalPathSync(path.join(workspaceDir, ".opencode", "skills")) : "";
  const userSkillsRoot = home ? canonicalPathSync(path.join(home, ".config", "opencode", "skills")) : "";
  return { projectSkillsRoot, userSkillsRoot };
}
function folded(pathModule, value) {
  return pathModule === win322 ? value.toLowerCase() : value;
}
function isDirectChildOfScopeRoot(skillPath, scope, roots) {
  if (!skillPath)
    return false;
  const root = scope === "project" ? roots?.projectSkillsRoot : roots?.userSkillsRoot;
  if (!root)
    return false;
  const syntax = pathFor2(skillPath);
  if (syntax === win322) {
    if (win322.basename(skillPath) !== "SKILL.md")
      return false;
    const skillDir2 = win322.dirname(skillPath);
    const parent = win322.dirname(skillDir2);
    if (win322.resolve(parent).toLowerCase() === win322.resolve(root).toLowerCase())
      return true;
    if (!isHostWindows)
      return false;
  }
  if (syntax.basename(skillPath) !== "SKILL.md")
    return false;
  const skillDir = canonicalPathSync(syntax.dirname(skillPath));
  const canonicalRoot = canonicalPathSync(root);
  if (!skillDir || !canonicalRoot)
    return false;
  return isSamePath(path.dirname(skillDir), canonicalRoot);
}
function classifySkillSource(skillPath, roots) {
  if (!skillPath)
    return "unknown";
  const syntax = pathFor2(skillPath);
  const normalized = syntax === win322 ? skillPath.replace(/\\/g, "/") : skillPath;
  const segments = normalized.split("/").filter(Boolean);
  const fold = (value) => folded(syntax, value);
  const isPlugin = segments.some((segment, index) => fold(segment) === "node_modules" || fold(segment) === ".cache" && index + 1 < segments.length && fold(segments[index + 1]) === "opencode");
  if (isPlugin)
    return "plugin";
  if (segments.some((segment) => fold(segment) === "builtin"))
    return "builtin";
  if (isDirectChildOfScopeRoot(skillPath, "project", roots))
    return "project";
  if (isDirectChildOfScopeRoot(skillPath, "user", roots))
    return "user";
  return "unknown";
}
var SHORT_LABELS = {
  project: "proj",
  user: "user",
  plugin: "plug",
  builtin: "core",
  unknown: "ext "
};
var FULL_LABELS = {
  project: "project",
  user: "user",
  plugin: "plugin",
  builtin: "builtin",
  unknown: "external"
};
function sourceShortLabel(kind) {
  return SHORT_LABELS[kind] ?? SHORT_LABELS.unknown;
}
function sourceFullLabel(kind) {
  return FULL_LABELS[kind] ?? FULL_LABELS.unknown;
}
function countSkillSources(skills) {
  const counts = { proj: 0, user: 0, plug: 0, core: 0, ext: 0 };
  for (const skill of skills) {
    if (skill.source === "project")
      counts.proj += 1;
    else if (skill.source === "user")
      counts.user += 1;
    else if (skill.source === "plugin")
      counts.plug += 1;
    else if (skill.source === "builtin")
      counts.core += 1;
    else
      counts.ext += 1;
  }
  return counts;
}

// src/components/skills-panel.tsx
var DEFAULT_VISIBLE_SKILLS = 10;
function SkillsPanel(props) {
  const activeColor = () => props.theme().text.feedback.success.base;
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff";
  const displayedSkills = createMemo(() => {
    const loaded = props.loadedIDs();
    return sortSkillsByLoaded(props.skills(), loaded, props.invokingIDs());
  });
  const visibleLimit = createMemo(() => {
    const limit = props.visibleSkills();
    return Number.isFinite(limit) && limit > 0 ? Math.max(1, Math.floor(limit)) : DEFAULT_VISIBLE_SKILLS;
  });
  const hiddenCount = createMemo(() => Math.max(0, displayedSkills().length - visibleLimit()));
  const visibleRows = createMemo(() => props.showAll() || displayedSkills().length <= visibleLimit() ? displayedSkills() : displayedSkills().slice(0, visibleLimit()));
  const sourceRoots = createMemo(() => sourceRootsFor(props.locationDirectory(), homedir2()));
  return (() => {
    var _el$ = _$createElement3("box");
    _$setProp3(_el$, "flexDirection", "column");
    _$setProp3(_el$, "width", "100%");
    _$insert3(_el$, _$createComponent2(Show2, {
      get when() {
        return displayedSkills().length > 0;
      },
      get fallback() {
        return (() => {
          var _el$5 = _$createElement3("text");
          _$setProp3(_el$5, "width", "100%");
          _$setProp3(_el$5, "flexShrink", 0);
          _$setProp3(_el$5, "wrapMode", "char");
          _$insert3(_el$5, () => props.emptyMessage());
          _$effect3((_$p) => _$setProp3(_el$5, "fg", props.theme().text.muted, _$p));
          return _el$5;
        })();
      },
      get children() {
        return [_$createComponent2(For2, {
          get each() {
            return visibleRows();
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
              var _el$6 = _$createElement3("box"), _el$7 = _$createElement3("text"), _el$8 = _$createElement3("text");
              _$insertNode2(_el$6, _el$7);
              _$insertNode2(_el$6, _el$8);
              _$setProp3(_el$6, "width", "100%");
              _$setProp3(_el$6, "height", 1);
              _$setProp3(_el$6, "flexDirection", "row");
              _$setProp3(_el$6, "columnGap", 1);
              _$setProp3(_el$6, "onMouseUp", onRowMouseUp);
              _$insert3(_el$6, _$createComponent2(ActivityIndicator, {
                active: invoking,
                used,
                color: () => invoking() ? activeColor() : color()
              }), _el$7);
              _$setProp3(_el$7, "flexGrow", 1);
              _$setProp3(_el$7, "minWidth", 0);
              _$setProp3(_el$7, "height", 1);
              _$setProp3(_el$7, "flexShrink", 1);
              _$setProp3(_el$7, "wrapMode", "none");
              _$setProp3(_el$7, "truncate", true);
              _$insert3(_el$7, () => skill.name ?? skill.id);
              _$setProp3(_el$8, "width", 4);
              _$setProp3(_el$8, "height", 1);
              _$setProp3(_el$8, "flexShrink", 0);
              _$setProp3(_el$8, "wrapMode", "none");
              _$insert3(_el$8, () => sourceShortLabel(classifySkillSource(skill.path, sourceRoots())));
              _$effect3((_p$) => {
                var _v$3 = `skills-panel.${skill.id}`, _v$4 = color(), _v$5 = `skills-panel.${skill.id}.source`, _v$6 = props.theme().text.muted;
                _v$3 !== _p$.e && (_p$.e = _$setProp3(_el$6, "id", _v$3, _p$.e));
                _v$4 !== _p$.t && (_p$.t = _$setProp3(_el$7, "fg", _v$4, _p$.t));
                _v$5 !== _p$.a && (_p$.a = _$setProp3(_el$8, "id", _v$5, _p$.a));
                _v$6 !== _p$.o && (_p$.o = _$setProp3(_el$8, "fg", _v$6, _p$.o));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined,
                o: undefined
              });
              return _el$6;
            })();
          }
        }), _$createComponent2(Show2, {
          get when() {
            return hiddenCount() > 0;
          },
          get children() {
            var _el$2 = _$createElement3("box"), _el$3 = _$createElement3("text"), _el$4 = _$createElement3("text");
            _$insertNode2(_el$2, _el$3);
            _$insertNode2(_el$2, _el$4);
            _$setProp3(_el$2, "id", "skills-panel.more");
            _$setProp3(_el$2, "width", "100%");
            _$setProp3(_el$2, "flexDirection", "row");
            _$setProp3(_el$2, "columnGap", 1);
            _$setProp3(_el$2, "onMouseUp", (event) => {
              if (event.button !== 0 && event.button !== 2)
                return;
              event.preventDefault();
              event.stopPropagation();
              props.onToggleShowAll();
            });
            _$setProp3(_el$3, "flexShrink", 0);
            _$insert3(_el$3, () => props.showAll() ? "\u25BE" : "\u25B8");
            _$setProp3(_el$4, "flexGrow", 1);
            _$setProp3(_el$4, "minWidth", 0);
            _$setProp3(_el$4, "height", 1);
            _$setProp3(_el$4, "flexShrink", 1);
            _$setProp3(_el$4, "wrapMode", "none");
            _$setProp3(_el$4, "truncate", true);
            _$insert3(_el$4, (() => {
              var _c$ = _$memo2(() => !!props.showAll());
              return () => _c$() ? "Show less" : hiddenCount() + " more";
            })());
            _$effect3((_p$) => {
              var _v$ = props.theme().text.muted, _v$2 = props.theme().text.muted;
              _v$ !== _p$.e && (_p$.e = _$setProp3(_el$3, "fg", _v$, _p$.e));
              _v$2 !== _p$.t && (_p$.t = _$setProp3(_el$4, "fg", _v$2, _p$.t));
              return _p$;
            }, {
              e: undefined,
              t: undefined
            });
            return _el$2;
          }
        })];
      }
    }));
    return _el$;
  })();
}

// src/components/skills-mcp-bar.tsx
var GEAR_WIDTH = 2;
var DIVIDER_WIDTH = 1;
var REFRESH_WIDTH = 2;
var INITIAL_HEADER_WIDTH = 37;
var MCP_LABEL = "MCP";
var SKILL_LABEL = "SKILL";
function badgeWidthOf(candidate, label, count) {
  const iconPart = candidate.showIcon ? 1 + 1 : 0;
  const countPart = candidate.showCount ? 1 + count.length + 2 : 0;
  return candidate.padX + iconPart + label.length + countPart;
}
function naturalWidthOf(candidate, showSkillTab, mcpCount, skillCount) {
  const mcpWidth = badgeWidthOf(candidate, MCP_LABEL, mcpCount);
  const skillWidth = showSkillTab ? candidate.sepWidth + badgeWidthOf(candidate, SKILL_LABEL, skillCount) : 0;
  return 2 + mcpWidth + skillWidth + candidate.minSpacerWidth + DIVIDER_WIDTH + REFRESH_WIDTH + GEAR_WIDTH;
}
function computeHeaderLayout(input) {
  const showSkillTab = input.switchOn;
  const mcpCount = String(input.mcpCount);
  const skillCount = String(input.skillCount);
  const candidates = [{
    tier: "wide",
    padX: 1,
    showIcon: true,
    showCount: true,
    sepWidth: showSkillTab ? 2 : 0,
    minSpacerWidth: 1
  }, {
    tier: "medium",
    padX: 1,
    showIcon: true,
    showCount: true,
    sepWidth: showSkillTab ? 1 : 0,
    minSpacerWidth: 1
  }, {
    tier: "compact",
    padX: 1,
    showIcon: false,
    showCount: true,
    sepWidth: showSkillTab ? 1 : 0,
    minSpacerWidth: 1
  }, {
    tier: "minimal",
    padX: 1,
    showIcon: false,
    showCount: false,
    sepWidth: showSkillTab ? 1 : 0,
    minSpacerWidth: 1
  }];
  for (const candidate of candidates) {
    const naturalWidth = naturalWidthOf(candidate, showSkillTab, mcpCount, skillCount);
    if (naturalWidth <= input.width) {
      return {
        tier: candidate.tier,
        padX: candidate.padX,
        showIcon: candidate.showIcon,
        showCount: candidate.showCount,
        mcpLabel: MCP_LABEL,
        skillLabel: SKILL_LABEL,
        mcpCount,
        skillCount,
        showSkillTab,
        sepWidth: candidate.sepWidth,
        minSpacerWidth: candidate.minSpacerWidth,
        gearWidth: GEAR_WIDTH,
        dividerWidth: DIVIDER_WIDTH,
        refreshWidth: REFRESH_WIDTH,
        naturalWidth
      };
    }
  }
  const fallback = {
    tier: "minimal",
    padX: 0,
    showIcon: false,
    showCount: false,
    sepWidth: 0,
    minSpacerWidth: 0
  };
  return {
    tier: fallback.tier,
    padX: fallback.padX,
    showIcon: fallback.showIcon,
    showCount: fallback.showCount,
    mcpLabel: MCP_LABEL,
    skillLabel: SKILL_LABEL,
    mcpCount,
    skillCount,
    showSkillTab,
    sepWidth: fallback.sepWidth,
    minSpacerWidth: fallback.minSpacerWidth,
    gearWidth: GEAR_WIDTH,
    dividerWidth: DIVIDER_WIDTH,
    refreshWidth: REFRESH_WIDTH,
    naturalWidth: naturalWidthOf(fallback, showSkillTab, mcpCount, skillCount)
  };
}
function SkillsMcpBar(props) {
  const [hovered, setHovered] = createSignal3(undefined);
  const [headerWidth, setHeaderWidth] = createSignal3(INITIAL_HEADER_WIDTH);
  const [showAll, setShowAll] = createSignal3(false);
  const [refreshFrame, setRefreshFrame] = createSignal3(0);
  createEffect3(() => {
    if (!props.refreshing()) {
      setRefreshFrame(0);
      return;
    }
    setRefreshFrame(0);
    const timer = setInterval(() => {
      setRefreshFrame((index) => (index + 1) % SPINNER_FRAMES.length);
    }, SPINNER_INTERVAL_MS);
    onCleanup3(() => clearInterval(timer));
  });
  const refreshGlyph = () => props.refreshing() ? SPINNER_FRAMES[refreshFrame()] : "\u21BB";
  const layout = createMemo2(() => computeHeaderLayout({
    width: headerWidth(),
    switchOn: props.switchOn(),
    mcpCount: props.servers().length,
    skillCount: props.skills().length
  }));
  const normalColor = () => props.themeMode() === "light" ? "#000000" : "#ffffff";
  const mcpPalette = (selected, isHovered) => {
    if (selected) {
      const left2 = RGBA3.fromHex("#8199B2");
      const frame = RGBA3.fromHex("#AFC7DF");
      const bg = isHovered ? mixRgba(left2, frame, 0.2) : left2;
      return {
        bg,
        fg: RGBA3.fromHex("#142019"),
        countBg: RGBA3.fromHex("#35495E"),
        countFg: frame
      };
    }
    const left = RGBA3.fromHex("#252F3B");
    const right = RGBA3.fromHex("#1E2630");
    const text = RGBA3.fromHex("#71859B");
    return {
      bg: isHovered ? mixRgba(left, text, 0.15) : left,
      fg: text,
      countBg: isHovered ? mixRgba(right, text, 0.12) : right,
      countFg: text
    };
  };
  const skillPalette = (selected, isHovered) => {
    if (selected) {
      const left2 = RGBA3.fromHex("#8DAA7D");
      const frame = RGBA3.fromHex("#BBD9A6");
      const bg = isHovered ? mixRgba(left2, frame, 0.2) : left2;
      return {
        bg,
        fg: RGBA3.fromHex("#142019"),
        countBg: RGBA3.fromHex("#3C5033"),
        countFg: frame
      };
    }
    const left = RGBA3.fromHex("#293526");
    const right = RGBA3.fromHex("#222C20");
    const text = RGBA3.fromHex("#7C9471");
    return {
      bg: isHovered ? mixRgba(left, text, 0.15) : left,
      fg: text,
      countBg: isHovered ? mixRgba(right, text, 0.12) : right,
      countFg: text
    };
  };
  const [stateTrigger, setStateTrigger] = createSignal3(0);
  const [previousTab, setPreviousTab] = createSignal3(undefined);
  let currentTab = props.activeTab();
  createEffect3(() => {
    const tab = props.activeTab();
    if (tab === currentTab)
      return;
    setPreviousTab(currentTab);
    currentTab = tab;
    setStateTrigger((value) => value + 1);
  });
  const stateProgress = useEasedProgress(stateTrigger);
  const stateAmount = (tab) => {
    const progress = stateProgress();
    if (props.activeTab() === tab)
      return progress;
    if (previousTab() === tab)
      return 1 - progress;
    return 0;
  };
  const blendColors = (tab) => {
    const palette = tab === "mcp" ? mcpPalette : skillPalette;
    const isHovered = hovered() === tab;
    const active = palette(true, isHovered);
    const inactive = palette(false, isHovered);
    const amount = stateAmount(tab);
    return {
      bg: mixRgba(inactive.bg, active.bg, amount),
      fg: mixRgba(inactive.fg, active.fg, amount),
      countBg: mixRgba(inactive.countBg, active.countBg, amount),
      countFg: mixRgba(inactive.countFg, active.countFg, amount)
    };
  };
  const mcpColors = createMemo2(() => blendColors("mcp"));
  const skillColors = createMemo2(() => blendColors("skill"));
  const mcpInvoking = useMinimumActive(createMemo2(() => {
    const s = props.invoking();
    return s != null && s.size > 0;
  }));
  const mcpBreath = useBreathingWeight(mcpInvoking);
  const mcpIconFg = () => !mcpInvoking() ? mcpColors().fg : mixRgb(mcpPalette(false, false).fg, mcpPalette(true, false).fg, mcpBreath());
  const skillInvoking = useMinimumActive(createMemo2(() => props.invokingIDs().size > 0));
  const skillBreath = useBreathingWeight(skillInvoking);
  const skillIconFg = () => !skillInvoking() ? skillColors().fg : mixRgb(skillPalette(false, false).fg, skillPalette(true, false).fg, skillBreath());
  const refreshHover = () => hovered() === "refresh";
  const refreshHoverBg = () => refreshHover() ? props.theme().background.raised.base : undefined;
  const refreshFg = () => props.refreshing() ? props.theme().text.muted : refreshHover() ? props.theme().text.base : props.theme().text.muted;
  const gearHoverBg = () => hovered() === "gear" ? props.theme().background.raised.base : undefined;
  const gearHoverFg = () => hovered() === "gear" ? props.theme().text.base : props.theme().text.muted;
  const guardDown = (event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  const guardUp = (action) => (event) => {
    if (event.button !== 0)
      return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  const hoverOn = (target) => (event) => {
    event.stopPropagation();
    setHovered(target);
  };
  const clearHover = (event) => {
    event?.stopPropagation();
    setHovered(undefined);
  };
  const onMcpChipClick = () => {
    props.onSelectTab("mcp");
  };
  const onSkillChipClick = () => {
    props.onSelectTab("skill");
  };
  const mcpBadgeWidth = () => badgeWidthOf(layout(), layout().mcpLabel, layout().mcpCount);
  const skillBadgeWidth = () => badgeWidthOf(layout(), layout().skillLabel, layout().skillCount);
  return (() => {
    var _el$ = _$createElement4("box"), _el$2 = _$createElement4("box"), _el$3 = _$createElement4("box"), _el$4 = _$createElement4("text"), _el$5 = _$createElement4("box"), _el$9 = _$createElement4("text"), _el$20 = _$createElement4("box"), _el$21 = _$createElement4("text"), _el$23 = _$createElement4("box"), _el$24 = _$createElement4("text"), _el$25 = _$createElement4("box"), _el$26 = _$createElement4("text");
    _$insertNode3(_el$, _el$2);
    _$setProp4(_el$, "id", "mcp-skill-bar");
    _$setProp4(_el$, "flexDirection", "column");
    _$setProp4(_el$, "paddingRight", 1);
    _$setProp4(_el$, "onMouseMove", clearHover);
    _$insertNode3(_el$2, _el$3);
    _$insertNode3(_el$2, _el$5);
    _$insertNode3(_el$2, _el$20);
    _$insertNode3(_el$2, _el$21);
    _$insertNode3(_el$2, _el$23);
    _$insertNode3(_el$2, _el$25);
    _$setProp4(_el$2, "id", "mcp-skill-bar.header");
    _$setProp4(_el$2, "width", "100%");
    _$setProp4(_el$2, "height", 1);
    _$setProp4(_el$2, "flexDirection", "row");
    _$setProp4(_el$2, "alignItems", "flex-start");
    _$setProp4(_el$2, "onSizeChange", function() {
      setHeaderWidth(this.width);
    });
    _$insertNode3(_el$3, _el$4);
    _$setProp4(_el$3, "id", "mcp-skill-bar.toggle");
    _$setProp4(_el$3, "width", 2);
    _$setProp4(_el$3, "height", 1);
    _$setProp4(_el$3, "flexShrink", 0);
    _$setProp4(_el$3, "onMouseDown", guardDown);
    _$setProp4(_el$4, "height", 1);
    _$setProp4(_el$4, "width", 2);
    _$setProp4(_el$4, "wrapMode", "none");
    _$insert4(_el$4, () => props.collapsed() ? "\u25B6" : "\u25BC");
    _$insertNode3(_el$5, _el$9);
    _$setProp4(_el$5, "id", "mcp-skill-bar.tab-mcp");
    _$setProp4(_el$5, "flexDirection", "row");
    _$setProp4(_el$5, "height", 1);
    _$setProp4(_el$5, "flexShrink", 0);
    _$setProp4(_el$5, "onMouseDown", guardDown);
    _$insert4(_el$5, _$createComponent3(Show3, {
      get when() {
        return layout().showIcon;
      },
      get children() {
        return [(() => {
          var _el$6 = _$createElement4("text");
          _$insertNode3(_el$6, _$createTextNode2(`\u29C9`));
          _$setProp4(_el$6, "height", 1);
          _$setProp4(_el$6, "width", 1);
          _$setProp4(_el$6, "flexShrink", 0);
          _$setProp4(_el$6, "wrapMode", "none");
          _$effect4((_p$) => {
            var _v$ = mcpIconFg(), _v$2 = TextAttributes.BOLD;
            _v$ !== _p$.e && (_p$.e = _$setProp4(_el$6, "fg", _v$, _p$.e));
            _v$2 !== _p$.t && (_p$.t = _$setProp4(_el$6, "attributes", _v$2, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$6;
        })(), (() => {
          var _el$8 = _$createElement4("box");
          _$setProp4(_el$8, "width", 1);
          _$setProp4(_el$8, "height", 1);
          _$setProp4(_el$8, "flexShrink", 0);
          return _el$8;
        })()];
      }
    }), _el$9);
    _$setProp4(_el$9, "height", 1);
    _$setProp4(_el$9, "flexShrink", 0);
    _$setProp4(_el$9, "wrapMode", "none");
    _$insert4(_el$9, () => layout().mcpLabel);
    _$insert4(_el$5, _$createComponent3(Show3, {
      get when() {
        return layout().showCount;
      },
      get children() {
        return [(() => {
          var _el$0 = _$createElement4("box");
          _$setProp4(_el$0, "width", 1);
          _$setProp4(_el$0, "height", 1);
          _$setProp4(_el$0, "flexShrink", 0);
          return _el$0;
        })(), (() => {
          var _el$1 = _$createElement4("box"), _el$10 = _$createElement4("text");
          _$insertNode3(_el$1, _el$10);
          _$setProp4(_el$1, "id", "mcp-skill-bar.tab-mcp.count");
          _$setProp4(_el$1, "flexDirection", "row");
          _$setProp4(_el$1, "height", 1);
          _$setProp4(_el$1, "paddingX", 1);
          _$setProp4(_el$1, "flexShrink", 0);
          _$setProp4(_el$10, "height", 1);
          _$setProp4(_el$10, "flexShrink", 0);
          _$setProp4(_el$10, "wrapMode", "none");
          _$insert4(_el$10, () => layout().mcpCount);
          _$effect4((_p$) => {
            var _v$3 = mcpColors().countBg, _v$4 = layout().mcpCount.length, _v$5 = mcpColors().countFg;
            _v$3 !== _p$.e && (_p$.e = _$setProp4(_el$1, "backgroundColor", _v$3, _p$.e));
            _v$4 !== _p$.t && (_p$.t = _$setProp4(_el$10, "width", _v$4, _p$.t));
            _v$5 !== _p$.a && (_p$.a = _$setProp4(_el$10, "fg", _v$5, _p$.a));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined
          });
          return _el$1;
        })()];
      }
    }), null);
    _$insert4(_el$2, _$createComponent3(Show3, {
      get when() {
        return layout().showSkillTab;
      },
      get children() {
        return [(() => {
          var _el$11 = _$createElement4("box");
          _$setProp4(_el$11, "height", 1);
          _$setProp4(_el$11, "flexShrink", 0);
          _$setProp4(_el$11, "onMouseMove", clearHover);
          _$effect4((_$p) => _$setProp4(_el$11, "width", layout().sepWidth, _$p));
          return _el$11;
        })(), (() => {
          var _el$12 = _$createElement4("box"), _el$16 = _$createElement4("text");
          _$insertNode3(_el$12, _el$16);
          _$setProp4(_el$12, "id", "mcp-skill-bar.tab-skill");
          _$setProp4(_el$12, "flexDirection", "row");
          _$setProp4(_el$12, "height", 1);
          _$setProp4(_el$12, "flexShrink", 0);
          _$setProp4(_el$12, "onMouseDown", guardDown);
          _$insert4(_el$12, _$createComponent3(Show3, {
            get when() {
              return layout().showIcon;
            },
            get children() {
              return [(() => {
                var _el$13 = _$createElement4("text");
                _$insertNode3(_el$13, _$createTextNode2(`\u2756`));
                _$setProp4(_el$13, "height", 1);
                _$setProp4(_el$13, "width", 1);
                _$setProp4(_el$13, "flexShrink", 0);
                _$setProp4(_el$13, "wrapMode", "none");
                _$effect4((_p$) => {
                  var _v$6 = skillIconFg(), _v$7 = TextAttributes.BOLD;
                  _v$6 !== _p$.e && (_p$.e = _$setProp4(_el$13, "fg", _v$6, _p$.e));
                  _v$7 !== _p$.t && (_p$.t = _$setProp4(_el$13, "attributes", _v$7, _p$.t));
                  return _p$;
                }, {
                  e: undefined,
                  t: undefined
                });
                return _el$13;
              })(), (() => {
                var _el$15 = _$createElement4("box");
                _$setProp4(_el$15, "width", 1);
                _$setProp4(_el$15, "height", 1);
                _$setProp4(_el$15, "flexShrink", 0);
                return _el$15;
              })()];
            }
          }), _el$16);
          _$setProp4(_el$16, "height", 1);
          _$setProp4(_el$16, "flexShrink", 0);
          _$setProp4(_el$16, "wrapMode", "none");
          _$insert4(_el$16, () => layout().skillLabel);
          _$insert4(_el$12, _$createComponent3(Show3, {
            get when() {
              return layout().showCount;
            },
            get children() {
              return [(() => {
                var _el$17 = _$createElement4("box");
                _$setProp4(_el$17, "width", 1);
                _$setProp4(_el$17, "height", 1);
                _$setProp4(_el$17, "flexShrink", 0);
                return _el$17;
              })(), (() => {
                var _el$18 = _$createElement4("box"), _el$19 = _$createElement4("text");
                _$insertNode3(_el$18, _el$19);
                _$setProp4(_el$18, "id", "mcp-skill-bar.tab-skill.count");
                _$setProp4(_el$18, "flexDirection", "row");
                _$setProp4(_el$18, "height", 1);
                _$setProp4(_el$18, "paddingX", 1);
                _$setProp4(_el$18, "flexShrink", 0);
                _$setProp4(_el$19, "height", 1);
                _$setProp4(_el$19, "flexShrink", 0);
                _$setProp4(_el$19, "wrapMode", "none");
                _$insert4(_el$19, () => layout().skillCount);
                _$effect4((_p$) => {
                  var _v$8 = skillColors().countBg, _v$9 = layout().skillCount.length, _v$0 = skillColors().countFg;
                  _v$8 !== _p$.e && (_p$.e = _$setProp4(_el$18, "backgroundColor", _v$8, _p$.e));
                  _v$9 !== _p$.t && (_p$.t = _$setProp4(_el$19, "width", _v$9, _p$.t));
                  _v$0 !== _p$.a && (_p$.a = _$setProp4(_el$19, "fg", _v$0, _p$.a));
                  return _p$;
                }, {
                  e: undefined,
                  t: undefined,
                  a: undefined
                });
                return _el$18;
              })()];
            }
          }), null);
          _$effect4((_p$) => {
            var _v$1 = skillBadgeWidth(), _v$10 = layout().padX, _v$11 = skillColors().bg, _v$12 = hoverOn("skill"), _v$13 = guardUp(onSkillChipClick), _v$14 = layout().skillLabel.length, _v$15 = skillColors().fg, _v$16 = props.activeTab() === "skill" ? TextAttributes.BOLD : TextAttributes.NONE;
            _v$1 !== _p$.e && (_p$.e = _$setProp4(_el$12, "width", _v$1, _p$.e));
            _v$10 !== _p$.t && (_p$.t = _$setProp4(_el$12, "paddingLeft", _v$10, _p$.t));
            _v$11 !== _p$.a && (_p$.a = _$setProp4(_el$12, "backgroundColor", _v$11, _p$.a));
            _v$12 !== _p$.o && (_p$.o = _$setProp4(_el$12, "onMouseMove", _v$12, _p$.o));
            _v$13 !== _p$.i && (_p$.i = _$setProp4(_el$12, "onMouseUp", _v$13, _p$.i));
            _v$14 !== _p$.n && (_p$.n = _$setProp4(_el$16, "width", _v$14, _p$.n));
            _v$15 !== _p$.s && (_p$.s = _$setProp4(_el$16, "fg", _v$15, _p$.s));
            _v$16 !== _p$.h && (_p$.h = _$setProp4(_el$16, "attributes", _v$16, _p$.h));
            return _p$;
          }, {
            e: undefined,
            t: undefined,
            a: undefined,
            o: undefined,
            i: undefined,
            n: undefined,
            s: undefined,
            h: undefined
          });
          return _el$12;
        })()];
      }
    }), _el$20);
    _$setProp4(_el$20, "flexGrow", 1);
    _$setProp4(_el$20, "height", 1);
    _$setProp4(_el$20, "onMouseMove", clearHover);
    _$insertNode3(_el$21, _$createTextNode2(`\u2502`));
    _$setProp4(_el$21, "id", "mcp-skill-bar.divider");
    _$setProp4(_el$21, "width", 1);
    _$setProp4(_el$21, "height", 1);
    _$setProp4(_el$21, "flexShrink", 0);
    _$setProp4(_el$21, "wrapMode", "none");
    _$setProp4(_el$21, "onMouseMove", clearHover);
    _$insertNode3(_el$23, _el$24);
    _$setProp4(_el$23, "id", "mcp-skill-bar.refresh");
    _$setProp4(_el$23, "width", 2);
    _$setProp4(_el$23, "height", 1);
    _$setProp4(_el$23, "flexShrink", 0);
    _$setProp4(_el$23, "onMouseDown", guardDown);
    _$setProp4(_el$24, "height", 1);
    _$setProp4(_el$24, "width", 2);
    _$setProp4(_el$24, "wrapMode", "none");
    _$setProp4(_el$24, "textAlign", "right");
    _$insert4(_el$24, refreshGlyph);
    _$insertNode3(_el$25, _el$26);
    _$setProp4(_el$25, "id", "mcp-skill-bar.manage");
    _$setProp4(_el$25, "width", 2);
    _$setProp4(_el$25, "height", 1);
    _$setProp4(_el$25, "flexShrink", 0);
    _$setProp4(_el$25, "onMouseDown", guardDown);
    _$insertNode3(_el$26, _$createTextNode2(`\u2699`));
    _$setProp4(_el$26, "height", 1);
    _$setProp4(_el$26, "width", 2);
    _$setProp4(_el$26, "wrapMode", "none");
    _$setProp4(_el$26, "textAlign", "right");
    _$insert4(_el$, _$createComponent3(Show3, {
      get when() {
        return !props.collapsed();
      },
      get children() {
        return [(() => {
          var _el$28 = _$createElement4("box");
          _$setProp4(_el$28, "id", "mcp-skill-bar.gap");
          _$setProp4(_el$28, "height", 1);
          _$setProp4(_el$28, "width", "100%");
          _$setProp4(_el$28, "flexShrink", 0);
          return _el$28;
        })(), _$createComponent3(Show3, {
          get when() {
            return props.activeTab() === "mcp" || !props.switchOn();
          },
          get fallback() {
            return _$createComponent3(SkillsPanel, {
              get skills() {
                return props.skills;
              },
              get scope() {
                return props.skillScope;
              },
              get loadedIDs() {
                return props.loadedIDs;
              },
              get invokingIDs() {
                return props.invokingIDs;
              },
              get dismissedIDs() {
                return props.dismissedIDs;
              },
              get emptyMessage() {
                return props.emptyMessage;
              },
              get theme() {
                return props.theme;
              },
              get themeMode() {
                return props.themeMode;
              },
              get locationDirectory() {
                return props.locationDirectory;
              },
              get visibleSkills() {
                return props.visibleSkills;
              },
              showAll,
              onToggleShowAll: () => setShowAll((value) => !value),
              get onSkillClick() {
                return props.onSkillClick;
              }
            });
          },
          get children() {
            return _$createComponent3(McpPanel, {
              get servers() {
                return props.servers;
              },
              get invoking() {
                return props.invoking;
              },
              get used() {
                return props.used;
              },
              get dismissed() {
                return props.dismissed;
              },
              get onServerClick() {
                return props.onServerClick;
              },
              get onServerRetry() {
                return props.onServerRetry;
              },
              get theme() {
                return props.theme;
              },
              get themeMode() {
                return props.themeMode;
              }
            });
          }
        })];
      }
    }), null);
    _$effect4((_p$) => {
      var _v$17 = guardUp(props.onToggleCollapsed), _v$18 = normalColor(), _v$19 = mcpBadgeWidth(), _v$20 = layout().padX, _v$21 = mcpColors().bg, _v$22 = hoverOn("mcp"), _v$23 = guardUp(onMcpChipClick), _v$24 = layout().mcpLabel.length, _v$25 = mcpColors().fg, _v$26 = props.activeTab() === "mcp" ? TextAttributes.BOLD : TextAttributes.NONE, _v$27 = layout().minSpacerWidth, _v$28 = props.theme().text.muted, _v$29 = refreshHoverBg(), _v$30 = hoverOn("refresh"), _v$31 = guardUp(props.onRefresh), _v$32 = refreshFg(), _v$33 = gearHoverBg(), _v$34 = hoverOn("gear"), _v$35 = guardUp(props.onOpenManage), _v$36 = gearHoverFg();
      _v$17 !== _p$.e && (_p$.e = _$setProp4(_el$3, "onMouseUp", _v$17, _p$.e));
      _v$18 !== _p$.t && (_p$.t = _$setProp4(_el$4, "fg", _v$18, _p$.t));
      _v$19 !== _p$.a && (_p$.a = _$setProp4(_el$5, "width", _v$19, _p$.a));
      _v$20 !== _p$.o && (_p$.o = _$setProp4(_el$5, "paddingLeft", _v$20, _p$.o));
      _v$21 !== _p$.i && (_p$.i = _$setProp4(_el$5, "backgroundColor", _v$21, _p$.i));
      _v$22 !== _p$.n && (_p$.n = _$setProp4(_el$5, "onMouseMove", _v$22, _p$.n));
      _v$23 !== _p$.s && (_p$.s = _$setProp4(_el$5, "onMouseUp", _v$23, _p$.s));
      _v$24 !== _p$.h && (_p$.h = _$setProp4(_el$9, "width", _v$24, _p$.h));
      _v$25 !== _p$.r && (_p$.r = _$setProp4(_el$9, "fg", _v$25, _p$.r));
      _v$26 !== _p$.d && (_p$.d = _$setProp4(_el$9, "attributes", _v$26, _p$.d));
      _v$27 !== _p$.l && (_p$.l = _$setProp4(_el$20, "minWidth", _v$27, _p$.l));
      _v$28 !== _p$.u && (_p$.u = _$setProp4(_el$21, "fg", _v$28, _p$.u));
      _v$29 !== _p$.c && (_p$.c = _$setProp4(_el$23, "backgroundColor", _v$29, _p$.c));
      _v$30 !== _p$.w && (_p$.w = _$setProp4(_el$23, "onMouseMove", _v$30, _p$.w));
      _v$31 !== _p$.m && (_p$.m = _$setProp4(_el$23, "onMouseUp", _v$31, _p$.m));
      _v$32 !== _p$.f && (_p$.f = _$setProp4(_el$24, "fg", _v$32, _p$.f));
      _v$33 !== _p$.y && (_p$.y = _$setProp4(_el$25, "backgroundColor", _v$33, _p$.y));
      _v$34 !== _p$.g && (_p$.g = _$setProp4(_el$25, "onMouseMove", _v$34, _p$.g));
      _v$35 !== _p$.p && (_p$.p = _$setProp4(_el$25, "onMouseUp", _v$35, _p$.p));
      _v$36 !== _p$.b && (_p$.b = _$setProp4(_el$26, "fg", _v$36, _p$.b));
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
      g: undefined,
      p: undefined,
      b: undefined
    });
    return _el$;
  })();
}

// src/components/skills-dialog.tsx
import { memo as _$memo4 } from "@opentui/solid";
import { insert as _$insert5 } from "@opentui/solid";
import { createTextNode as _$createTextNode3 } from "@opentui/solid";
import { createComponent as _$createComponent4 } from "@opentui/solid";
import { effect as _$effect5 } from "@opentui/solid";
import { insertNode as _$insertNode4 } from "@opentui/solid";
import { use as _$use } from "@opentui/solid";
import { setProp as _$setProp5 } from "@opentui/solid";
import { createElement as _$createElement5 } from "@opentui/solid";
import { CliRenderEvents } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/solid";
import { For as For3, Show as Show4, createEffect as createEffect4, createMemo as createMemo3, createSignal as createSignal4, onCleanup as onCleanup4 } from "solid-js";
import { dirname } from "path";

// src/sidebar-types.ts
var DEFAULT_MANAGER_FILTERS = {
  mcpStatus: "all",
  mcpName: "",
  skillSource: "all",
  skillName: ""
};

// src/settings-migrate.ts
var CURRENT_SETTINGS_VERSION = 2;
var VISIBLE_SKILL_VALUES = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
var DEFAULT_VISIBLE_SKILLS2 = 10;
function defaultStoredSettings() {
  return {
    settingsVersion: CURRENT_SETTINGS_VERSION,
    switch: "on",
    scope: "model",
    visibleSkills: DEFAULT_VISIBLE_SKILLS2,
    preview: "left-click",
    mention: "right-click",
    token: "listing",
    state: "on"
  };
}
var DISPLAY_MODES = ["model", "registered", "loaded"];
var CLICK_ACTIONS = ["left-click", "middle-click", "right-click", "off"];
var ON_OFF = ["on", "off"];
function asDisplayMode(value) {
  return typeof value === "string" && DISPLAY_MODES.includes(value) ? value : undefined;
}
function asClickAction(value) {
  return typeof value === "string" && CLICK_ACTIONS.includes(value) ? value : undefined;
}
function asOnOff(value) {
  return typeof value === "string" && ON_OFF.includes(value) ? value : undefined;
}
function asVisibleSkills(value) {
  return typeof value === "number" && VISIBLE_SKILL_VALUES.includes(value) ? value : undefined;
}
function migrateStoredSettings(raw) {
  const value = raw ?? {};
  const isV2 = value.settingsVersion === CURRENT_SETTINGS_VERSION;
  const token = isV2 && value.token === "off" ? "off" : "listing";
  return {
    switch: asOnOff(value.switch) ?? "on",
    scope: asDisplayMode(value.scope) ?? asDisplayMode(value.displayMode) ?? "model",
    visibleSkills: asVisibleSkills(value.visibleSkills) ?? DEFAULT_VISIBLE_SKILLS2,
    preview: asClickAction(value.preview) ?? "left-click",
    mention: asClickAction(value.mention) ?? "right-click",
    token,
    state: asOnOff(value.state) ?? "on",
    settingsVersion: CURRENT_SETTINGS_VERSION
  };
}

// src/mcp-data.ts
var ACTIVE_TOOL_STATUSES = new Set(["running", "streaming", "pending"]);
var SETTLED_TOOL_STATUSES = new Set(["completed", "error", "failed"]);
var CODE_MODE_TOOL_NAME = "execute";
function isMcpErrorStatus(status) {
  return status === "failed" || status === "needs_auth";
}
function prioritizeMcpErrors(servers) {
  const errors = [];
  const rest = [];
  for (const server of servers) {
    if (isMcpErrorStatus(server.status?.status))
      errors.push(server);
    else
      rest.push(server);
  }
  return [...errors, ...rest];
}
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

// src/version.ts
var PLUGIN_VERSION_LABEL = "v1.1.6";

// src/components/skills-dialog.tsx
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
  key: "visibleSkills",
  label: "Visible skills",
  category: "Sidebar Display",
  values: VISIBLE_SKILL_VALUES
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
var PAGES = ["mcp", "skill", "filter", "settings"];
var PAGE_LABELS = {
  mcp: "MCP",
  skill: "SKILL",
  filter: "Filter",
  settings: "Settings"
};
var MCP_STATUS_FILTERS = [{
  value: "all",
  label: "All"
}, {
  value: "connected",
  label: "Connected"
}, {
  value: "pending",
  label: "Pending"
}, {
  value: "failed",
  label: "Failed"
}, {
  value: "disabled",
  label: "Disabled"
}, {
  value: "needs_auth",
  label: "Needs auth"
}];
var SKILL_SOURCE_FILTERS = [{
  value: "all",
  label: "All"
}, {
  value: "proj",
  label: "proj"
}, {
  value: "user",
  label: "user"
}, {
  value: "plug",
  label: "plug"
}, {
  value: "core",
  label: "core"
}, {
  value: "ext",
  label: "ext"
}];
var FILTER_ROWS = ["mcpStatus", "mcpName", "skillSource", "skillName", "clear"];
var ADD_FIELDS = ["path", "scope", "submit", "cancel"];
var NO_LONGER_REGISTERED_NOTICE = {
  variant: "warning",
  text: "Skill is no longer registered; list refreshed"
};
var statusLabel2 = (status) => {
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
var skillTokenText = (skill) => {
  const tokens = estimateSkillTokens(skill, "listing");
  return tokens === undefined ? "-" : `~${formatTokenCount(tokens)}`;
};
var skillContentTokenText = (skill) => `~${formatTokenCount(estimateTokens(skill.content ?? ""))}`;
function SkillsDialog(props) {
  const dims = useTerminalDimensions();
  const theme = () => props.ctx.theme.surface("dialog");
  const [page, setPage] = createSignal4(props.initialPage);
  const [subView, setSubView] = createSignal4({
    kind: "list"
  });
  const [addField, setAddField] = createSignal4("path");
  const [pathInput, setPathInput] = createSignal4("");
  const [addScope, setAddScope] = createSignal4("project");
  const [busy, setBusy] = createSignal4(false);
  const [notice, setNotice] = createSignal4(undefined);
  const [settingsIndex, setSettingsIndex] = createSignal4(0);
  const [filterIndex, setFilterIndex] = createSignal4(0);
  const [editingField, setEditingField] = createSignal4(undefined);
  const [filterDraft, setFilterDraft] = createSignal4("");
  const [filterDraftOriginal, setFilterDraftOriginal] = createSignal4("");
  const [mcpIndex, setMcpIndex] = createSignal4(0);
  const [skillIndex, setSkillIndex] = createSignal4(0);
  const [detailChoice, setDetailChoice] = createSignal4(0);
  const [confirmChoice, setConfirmChoice] = createSignal4(0);
  let alive = true;
  onCleanup4(() => {
    alive = false;
  });
  const [pending, setPending] = createSignal4({});
  const value = (key) => pending()[key] ?? props.settings()[key];
  const conflict = () => value("preview") !== "off" && value("preview") === value("mention");
  let scroll;
  const click = (event, action) => {
    if (event.button !== 0)
      return;
    event.preventDefault();
    event.stopPropagation();
    action();
  };
  const clickIdle = (event, action) => {
    if (busy())
      return;
    click(event, action);
  };
  const close = () => {
    props.ctx.renderer.clearSelection();
    props.ctx.ui.dialog.clear();
  };
  const resetAddForm = () => {
    setPathInput("");
    setAddField("path");
    setAddScope("project");
  };
  const currentFilterIndex = () => Math.max(0, Math.min(FILTER_ROWS.length - 1, filterIndex()));
  const commitFilterEdit = () => {
    const field = editingField();
    if (!field)
      return;
    props.onChangeFilters({
      [field]: filterDraft()
    });
    setEditingField(undefined);
  };
  const cancelFilterEdit = () => {
    const field = editingField();
    if (!field)
      return;
    props.onChangeFilters({
      [field]: filterDraftOriginal()
    });
    setEditingField(undefined);
  };
  const beginFilterEdit = (field) => {
    const current = props.filters()[field] ?? "";
    setFilterIndex(field === "mcpName" ? 1 : 3);
    setEditingField(field);
    setFilterDraft(current);
    setFilterDraftOriginal(current);
    setNotice(undefined);
  };
  const moveFilter = (delta) => setFilterIndex(Math.max(0, Math.min(FILTER_ROWS.length - 1, currentFilterIndex() + delta)));
  const cycleFilterValue = (values, current, delta) => {
    const index = values.findIndex((item) => item.value === current);
    const start = index < 0 ? 0 : index;
    return values[(start + delta + values.length) % values.length].value;
  };
  const changeFilterRow = (delta, row = currentFilterIndex()) => {
    const key = FILTER_ROWS[row];
    if (key === "mcpStatus") {
      props.onChangeFilters({
        mcpStatus: cycleFilterValue(MCP_STATUS_FILTERS, props.filters().mcpStatus, delta)
      });
      setNotice(undefined);
    } else if (key === "skillSource") {
      props.onChangeFilters({
        skillSource: cycleFilterValue(SKILL_SOURCE_FILTERS, props.filters().skillSource, delta)
      });
      setNotice(undefined);
    }
  };
  const clearFilters = () => {
    setEditingField(undefined);
    props.onChangeFilters({
      ...DEFAULT_MANAGER_FILTERS
    });
    setNotice({
      variant: "info",
      text: "Filters cleared"
    });
  };
  const activateFilterRow = (row = currentFilterIndex()) => {
    const key = FILTER_ROWS[row];
    if (key === "mcpStatus" || key === "skillSource")
      changeFilterRow(1, row);
    else if (key === "mcpName" || key === "skillName")
      beginFilterEdit(key);
    else
      clearFilters();
  };
  const switchPage = (next) => {
    if (busy())
      return;
    if (editingField())
      commitFilterEdit();
    setPage(next);
    setSubView({
      kind: "list"
    });
    setNotice(undefined);
    resetAddForm();
    setDetailChoice(0);
    setConfirmChoice(0);
    setPending({});
    if (next === "settings")
      setSettingsIndex(0);
    else if (next === "mcp")
      setMcpIndex(0);
    else if (next === "filter")
      setFilterIndex(0);
    else
      setSkillIndex(0);
  };
  const backToList = () => {
    setSubView({
      kind: "list"
    });
    resetAddForm();
  };
  const enterAdd = () => {
    setSubView({
      kind: "add"
    });
    resetAddForm();
    setNotice(undefined);
  };
  const enterConfirmTrash = (skillId) => {
    setSubView({
      kind: "confirm-trash",
      skillId
    });
    setConfirmChoice(0);
    setNotice(undefined);
  };
  const openSkillDetail = (skillId) => {
    setSubView({
      kind: "detail",
      skillId
    });
    setDetailChoice(0);
  };
  const applyActionResult = (res, fromAdd) => {
    if (!res.ok) {
      setSubView(fromAdd ? {
        kind: "add"
      } : {
        kind: "list"
      });
      setNotice({
        variant: "error",
        text: res.error
      });
      return;
    }
    setSubView({
      kind: "list"
    });
    if (fromAdd)
      resetAddForm();
    setNotice({
      variant: res.warning === true ? "warning" : "success",
      text: res.message
    });
  };
  const moveSettings = (delta) => setSettingsIndex((index) => (index + delta + OPTIONS.length) % OPTIONS.length);
  const changeSettings = (delta, option = OPTIONS[settingsIndex()]) => {
    const index = option.values.indexOf(value(option.key));
    const next = option.values[(index + delta + option.values.length) % option.values.length];
    if (option.key === "preview" || option.key === "mention") {
      const other = option.key === "preview" ? "mention" : "preview";
      const action = next;
      if (action !== "off" && action === props.settings()[other]) {
        setPending({
          [option.key]: action
        });
        return;
      }
      setPending({});
    }
    if (option.key === "visibleSkills")
      props.onChange({
        visibleSkills: next
      });
    else if (option.key === "switch")
      props.onChange({
        switch: next
      });
    else if (option.key === "scope")
      props.onChange({
        scope: next
      });
    else if (option.key === "preview")
      props.onChange({
        preview: next
      });
    else if (option.key === "mention")
      props.onChange({
        mention: next
      });
  };
  const visibleServers = createMemo3(() => {
    const filters = props.filters();
    const nameQuery = filters.mcpName.trim().toLowerCase();
    return props.servers().filter((server) => (filters.mcpStatus === "all" || server.status.status === filters.mcpStatus) && (nameQuery.length === 0 || server.name.toLowerCase().includes(nameQuery)));
  });
  const activeMcpCount = () => props.servers().filter((server) => server.status.status === "connected").length;
  const errorMcpCount = () => props.servers().filter((server) => isMcpErrorStatus(server.status.status)).length;
  const mcpMeta = () => `${activeMcpCount()} active \xB7 ${errorMcpCount()} errors \xB7 ${visibleServers().length}/${props.servers().length} servers`;
  const currentMcpIndex = () => Math.max(0, Math.min(visibleServers().length, mcpIndex()));
  const moveMcp = (delta) => setMcpIndex(Math.max(0, Math.min(visibleServers().length, currentMcpIndex() + delta)));
  const activateMcpIndex = (index) => {
    if (busy())
      return;
    const servers = visibleServers();
    if (index >= servers.length) {
      props.onOpenNativeMcp();
      return;
    }
    const server = servers[index];
    if (server && (server.status.status === "failed" || server.status.status === "disabled"))
      props.onServerRetry(server);
  };
  const detailRow = createMemo3(() => {
    const sv = subView();
    return sv.kind === "detail" ? props.skillItems().find((row) => row.id === sv.skillId) : undefined;
  });
  const confirmRow = createMemo3(() => {
    const sv = subView();
    return sv.kind === "confirm-trash" ? props.skillItems().find((row) => row.id === sv.skillId) : undefined;
  });
  const visibleSkills = createMemo3(() => {
    const filters = props.filters();
    const nameQuery = filters.skillName.trim().toLowerCase();
    return props.skillItems().filter((skill) => (filters.skillSource === "all" || sourceShortLabel(skill.source).trim() === filters.skillSource) && (nameQuery.length === 0 || (skill.name ?? "").toLowerCase().includes(nameQuery) || skill.id.toLowerCase().includes(nameQuery)));
  });
  const detailChoiceCount = () => detailRow()?.deletable ? 2 : 1;
  const currentDetailChoice = () => Math.max(0, Math.min(detailChoice(), detailChoiceCount() - 1));
  const skillMeta = createMemo3(() => {
    const total = props.skillItems().length;
    const visible = visibleSkills().length;
    const counts = countSkillSources(props.skillItems());
    const prefix = visible !== total ? `${visible}/${total} skills` : `${total} skills`;
    return `${prefix} \xB7 proj ${counts.proj} \xB7 user ${counts.user} \xB7 plug ${counts.plug} \xB7 core ${counts.core} \xB7 ext ${counts.ext}`;
  });
  const currentSkillIndex = () => Math.max(0, Math.min(visibleSkills().length, skillIndex()));
  const skillTokenWidth = createMemo3(() => Math.max(2, ...visibleSkills().map((skill) => skillContentTokenText(skill).length)));
  const moveSkill = (delta) => setSkillIndex(Math.max(0, Math.min(visibleSkills().length, currentSkillIndex() + delta)));
  const moveDetailChoice = (delta) => {
    const count = detailChoiceCount();
    setDetailChoice((currentDetailChoice() + delta + count) % count);
  };
  const toggleConfirmChoice = (delta) => setConfirmChoice((choice) => (choice + delta + 2) % 2);
  const moveAddField = (delta) => {
    const index = ADD_FIELDS.indexOf(addField());
    setAddField(ADD_FIELDS[(index + delta + ADD_FIELDS.length) % ADD_FIELDS.length]);
  };
  const toggleAddScope = () => setAddScope((scope) => scope === "project" ? "user" : "project");
  const activateSkillListIndex = (index) => {
    if (busy())
      return;
    const items = visibleSkills();
    if (index >= items.length) {
      enterAdd();
      return;
    }
    const row = items[index];
    if (row)
      openSkillDetail(row.id);
  };
  const activateDetailChoice = () => {
    if (busy())
      return;
    const sv = subView();
    const row = detailRow();
    if (sv.kind !== "detail" || !row)
      return;
    if (row.deletable && currentDetailChoice() === 0)
      enterConfirmTrash(row.id);
    else
      backToList();
  };
  const submitImport = async () => {
    if (busy())
      return;
    if (pathInput().trim().length === 0) {
      setNotice({
        variant: "error",
        text: "Source directory is required"
      });
      setAddField("path");
      return;
    }
    setNotice(undefined);
    setBusy(true);
    try {
      const res = await props.onImportSkill(pathInput(), addScope());
      if (!alive)
        return;
      applyActionResult(res, true);
    } catch (error) {
      if (!alive)
        return;
      applyActionResult({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }, true);
    } finally {
      if (alive)
        setBusy(false);
    }
  };
  const runTrash = async () => {
    if (busy())
      return;
    const sv = subView();
    if (sv.kind !== "confirm-trash")
      return;
    const row = props.skillItems().find((item) => item.id === sv.skillId);
    if (!row) {
      setSubView({
        kind: "list"
      });
      setNotice(NO_LONGER_REGISTERED_NOTICE);
      return;
    }
    if (!row.deletable) {
      setSubView({
        kind: "list"
      });
      setNotice({
        variant: "error",
        text: "Skill is no longer deletable; list refreshed"
      });
      return;
    }
    setNotice(undefined);
    setBusy(true);
    try {
      const res = await props.onTrashSkill(row);
      if (!alive)
        return;
      applyActionResult(res, false);
    } catch (error) {
      if (!alive)
        return;
      applyActionResult({
        ok: false,
        error: error instanceof Error ? error.message : String(error)
      }, false);
    } finally {
      if (alive)
        setBusy(false);
    }
  };
  const activateConfirmChoice = () => {
    if (busy())
      return;
    if (confirmChoice() === 0)
      backToList();
    else
      runTrash();
  };
  const filterEditing = () => page() === "filter" && editingField() !== undefined;
  const canUseHorizontal = () => {
    if (filterEditing())
      return false;
    if (page() === "skill" && subView().kind === "add" && addField() === "path")
      return false;
    return true;
  };
  const onEscape = () => {
    if (busy())
      return;
    if (page() === "filter" && editingField()) {
      cancelFilterEdit();
      return;
    }
    if (page() === "skill" && subView().kind !== "list") {
      backToList();
      return;
    }
    close();
  };
  const onTab = (delta) => {
    if (busy() || filterEditing())
      return;
    if (page() === "skill" && subView().kind === "add") {
      moveAddField(delta);
      return;
    }
    const index = PAGES.indexOf(page());
    switchPage(PAGES[(index + delta + PAGES.length) % PAGES.length]);
  };
  const onVertical = (delta) => {
    if (busy() || delta === 0 || filterEditing())
      return;
    const currentPage = page();
    if (currentPage === "settings") {
      moveSettings(delta);
      return;
    }
    if (currentPage === "filter") {
      moveFilter(delta);
      return;
    }
    if (currentPage === "mcp") {
      moveMcp(delta);
      return;
    }
    const sv = subView();
    if (sv.kind === "add") {
      moveAddField(delta);
      return;
    }
    if (sv.kind === "detail") {
      moveDetailChoice(delta);
      return;
    }
    if (sv.kind === "confirm-trash") {
      toggleConfirmChoice(delta);
      return;
    }
    moveSkill(delta);
  };
  const onHome = () => {
    if (busy() || filterEditing())
      return;
    const currentPage = page();
    if (currentPage === "settings") {
      setSettingsIndex(0);
      return;
    }
    if (currentPage === "filter") {
      setFilterIndex(0);
      return;
    }
    if (currentPage === "mcp") {
      setMcpIndex(0);
      return;
    }
    const sv = subView();
    if (sv.kind === "add") {
      setAddField("path");
      return;
    }
    if (sv.kind === "detail") {
      setDetailChoice(0);
      return;
    }
    if (sv.kind === "confirm-trash") {
      setConfirmChoice(0);
      return;
    }
    setSkillIndex(0);
  };
  const onEnd = () => {
    if (busy() || filterEditing())
      return;
    const currentPage = page();
    if (currentPage === "settings") {
      setSettingsIndex(OPTIONS.length - 1);
      return;
    }
    if (currentPage === "filter") {
      setFilterIndex(FILTER_ROWS.length - 1);
      return;
    }
    if (currentPage === "mcp") {
      setMcpIndex(visibleServers().length);
      return;
    }
    const sv = subView();
    if (sv.kind === "add") {
      setAddField("cancel");
      return;
    }
    if (sv.kind === "detail") {
      setDetailChoice(detailChoiceCount() - 1);
      return;
    }
    if (sv.kind === "confirm-trash") {
      setConfirmChoice(1);
      return;
    }
    setSkillIndex(visibleSkills().length);
  };
  const onHorizontal = (delta) => {
    if (busy() || delta === 0 || !canUseHorizontal())
      return;
    const currentPage = page();
    if (currentPage === "settings") {
      changeSettings(delta);
      return;
    }
    if (currentPage === "filter") {
      const key = FILTER_ROWS[currentFilterIndex()];
      if (key === "mcpStatus" || key === "skillSource")
        changeFilterRow(delta);
      return;
    }
    if (currentPage !== "skill")
      return;
    const sv = subView();
    if (sv.kind === "detail") {
      moveDetailChoice(delta);
      return;
    }
    if (sv.kind === "confirm-trash") {
      toggleConfirmChoice(delta);
      return;
    }
    if (sv.kind === "add") {
      const field = addField();
      if (field === "scope")
        toggleAddScope();
      else if (field === "submit" || field === "cancel")
        setAddField(field === "submit" ? "cancel" : "submit");
    }
  };
  const onEnter = () => {
    if (busy())
      return;
    const currentPage = page();
    if (currentPage === "filter") {
      if (editingField()) {
        commitFilterEdit();
        return;
      }
      activateFilterRow();
      return;
    }
    if (currentPage === "settings") {
      changeSettings(1);
      return;
    }
    if (currentPage === "mcp") {
      activateMcpIndex(currentMcpIndex());
      return;
    }
    const sv = subView();
    if (sv.kind === "list") {
      activateSkillListIndex(currentSkillIndex());
      return;
    }
    if (sv.kind === "detail") {
      activateDetailChoice();
      return;
    }
    if (sv.kind === "confirm-trash") {
      activateConfirmChoice();
      return;
    }
    if (addField() === "cancel") {
      backToList();
      return;
    }
    submitImport();
  };
  const modalCommands = [{
    bind: "escape",
    enabled: () => !busy(),
    run: onEscape
  }, {
    bind: "tab",
    enabled: () => !busy() && !filterEditing(),
    run: () => onTab(1)
  }, {
    bind: "shift+tab",
    enabled: () => !busy() && !filterEditing(),
    run: () => onTab(-1)
  }, {
    bind: "up,ctrl+p",
    enabled: () => !busy() && !filterEditing(),
    run: () => onVertical(-1)
  }, {
    bind: "down,ctrl+n",
    enabled: () => !busy() && !filterEditing(),
    run: () => onVertical(1)
  }, {
    bind: "home",
    enabled: () => !busy() && !filterEditing(),
    run: onHome
  }, {
    bind: "end",
    enabled: () => !busy() && !filterEditing(),
    run: onEnd
  }, {
    bind: "left",
    enabled: () => !busy() && !filterEditing() && canUseHorizontal(),
    run: () => onHorizontal(-1)
  }, {
    bind: "right",
    enabled: () => !busy() && !filterEditing() && canUseHorizontal(),
    run: () => onHorizontal(1)
  }, {
    bind: "return",
    enabled: () => !busy(),
    run: onEnter
  }];
  props.ctx.keymap.layer(() => ({
    mode: "modal",
    priority: 10,
    commands: modalCommands
  }));
  createEffect4(() => {
    if (!alive || busy())
      return;
    const sv = subView();
    if (sv.kind !== "detail" && sv.kind !== "confirm-trash")
      return;
    if (!props.skillItems().some((row) => row.id === sv.skillId)) {
      setSubView({
        kind: "list"
      });
      setNotice(NO_LONGER_REGISTERED_NOTICE);
    }
  });
  createEffect4(() => {
    const max = visibleSkills().length;
    if (skillIndex() > max)
      setSkillIndex(max);
    else if (skillIndex() < 0)
      setSkillIndex(0);
  });
  createEffect4(() => {
    const max = visibleServers().length;
    if (mcpIndex() > max)
      setMcpIndex(max);
    else if (mcpIndex() < 0)
      setMcpIndex(0);
  });
  createEffect4(() => {
    const max = detailChoiceCount() - 1;
    if (detailChoice() > max)
      setDetailChoice(Math.max(0, max));
  });
  createEffect4(() => {
    if (page() !== "settings")
      return;
    const index = settingsIndex();
    const option = OPTIONS[Math.min(index, OPTIONS.length - 1)];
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
    onCleanup4(() => props.ctx.renderer.off(CliRenderEvents.FRAME, reveal));
  });
  const noticeColor = (variant) => {
    const t = theme();
    if (variant === "error")
      return t.text.feedback.error.base;
    if (variant === "warning")
      return t.text.feedback.warning.base;
    if (variant === "success")
      return t.text.feedback.success.base;
    return t.text.muted;
  };
  const hintText = () => {
    if (page() === "filter") {
      return editingField() ? "type to filter \xB7 enter done \xB7 esc cancel" : "tab next page \xB7 \u2191/\u2193 select \xB7 \u2190/\u2192 / enter change \xB7 esc close";
    }
    if (page() === "settings")
      return "\u2191/\u2193 select \xB7 \u2190/\u2192 / enter change \xB7 tab next page";
    if (page() === "mcp")
      return "\u2191/\u2193 select \xB7 enter open/retry \xB7 tab next page";
    const sv = subView();
    if (sv.kind === "detail")
      return "\u2190/\u2192 choose \xB7 enter confirm \xB7 esc back";
    if (sv.kind === "confirm-trash")
      return "\u2190/\u2192 choose \xB7 enter confirm \xB7 esc cancel";
    if (sv.kind === "add")
      return "tab field \xB7 \u2190/\u2192 change scope \xB7 enter import \xB7 esc back";
    return "\u2191/\u2193 select \xB7 enter open \xB7 tab next page";
  };
  const footer = () => {
    if (busy())
      return {
        text: "Working\u2026",
        color: theme().text.muted
      };
    if (page() === "settings" && conflict())
      return {
        text: "Button conflict \xB7 change not saved",
        color: theme().text.feedback.error.base
      };
    const current = notice();
    if (current)
      return {
        text: current.text,
        color: noticeColor(current.variant)
      };
    return {
      text: hintText(),
      color: theme().text.muted
    };
  };
  const selectedBg = () => theme().background.action.primary.focused;
  const selectedFg = () => theme().text.action.primary.focused;
  const actionBg = (selected) => selected ? selectedBg() : undefined;
  const actionFg = (selected) => selected ? selectedFg() : theme().text.base;
  const serverStatusColor = (status) => {
    if (status === "failed")
      return theme().text.feedback.error.base;
    if (status === "needs_auth")
      return theme().text.feedback.warning.base;
    return theme().text.muted;
  };
  const serverNameColor = (status) => {
    if (status === "failed")
      return theme().text.feedback.error.base;
    if (status === "needs_auth")
      return theme().text.feedback.warning.base;
    return theme().text.base;
  };
  const filterRowBg = (index) => currentFilterIndex() === index ? selectedBg() : undefined;
  const filterLabelFg = (index) => currentFilterIndex() === index ? selectedFg() : theme().text.base;
  const filterValueFg = (index) => currentFilterIndex() === index ? selectedFg() : theme().text.muted;
  const filterInput = (field) => (() => {
    var _el$ = _$createElement5("box"), _el$2 = _$createElement5("input");
    _$insertNode4(_el$, _el$2);
    _$setProp5(_el$, "flexGrow", 1);
    _$setProp5(_el$, "minWidth", 0);
    _$setProp5(_el$, "height", 1);
    _$use((value2) => {
      queueMicrotask(() => {
        if (!value2.isDestroyed)
          value2.focus();
      });
    }, _el$2);
    _$setProp5(_el$2, "id", "manager-filter.input");
    _$setProp5(_el$2, "placeholder", "type to filter\u2026");
    _$setProp5(_el$2, "width", "100%");
    _$setProp5(_el$2, "onInput", (value2) => {
      setFilterDraft(value2);
      const active = editingField();
      if (active)
        props.onChangeFilters({
          [active]: value2
        });
      setNotice(undefined);
    });
    _$effect5((_$p) => _$setProp5(_el$2, "value", filterDraft(), _$p));
    return _el$;
  })();
  return (() => {
    var _el$3 = _$createElement5("box"), _el$4 = _$createElement5("box"), _el$5 = _$createElement5("box"), _el$6 = _$createElement5("text"), _el$8 = _$createElement5("box"), _el$61 = _$createElement5("box"), _el$62 = _$createElement5("text");
    _$insertNode4(_el$3, _el$4);
    _$insertNode4(_el$3, _el$8);
    _$insertNode4(_el$3, _el$61);
    _$setProp5(_el$3, "width", "100%");
    _$setProp5(_el$3, "paddingBottom", 1);
    _$setProp5(_el$3, "flexDirection", "column");
    _$insertNode4(_el$4, _el$5);
    _$insertNode4(_el$4, _el$6);
    _$setProp5(_el$4, "id", "manager-dialog.nav");
    _$setProp5(_el$4, "flexDirection", "row");
    _$setProp5(_el$4, "height", 1);
    _$setProp5(_el$4, "flexShrink", 0);
    _$setProp5(_el$4, "paddingX", 2);
    _$setProp5(_el$4, "gap", 1);
    _$insert5(_el$4, _$createComponent4(For3, {
      each: PAGES,
      children: (p) => {
        const active = () => page() === p;
        return (() => {
          var _el$63 = _$createElement5("box"), _el$64 = _$createElement5("text");
          _$insertNode4(_el$63, _el$64);
          _$setProp5(_el$63, "id", `manager-dialog.nav.${p}`);
          _$setProp5(_el$63, "height", 1);
          _$setProp5(_el$63, "flexShrink", 0);
          _$setProp5(_el$63, "paddingX", 1);
          _$setProp5(_el$63, "onMouseDown", (event) => clickIdle(event, () => {}));
          _$setProp5(_el$63, "onMouseUp", (event) => clickIdle(event, () => switchPage(p)));
          _$insert5(_el$64, () => PAGE_LABELS[p]);
          _$effect5((_p$) => {
            var _v$28 = active() ? selectedBg() : undefined, _v$29 = active() ? selectedFg() : theme().text.base;
            _v$28 !== _p$.e && (_p$.e = _$setProp5(_el$63, "backgroundColor", _v$28, _p$.e));
            _v$29 !== _p$.t && (_p$.t = _$setProp5(_el$64, "fg", _v$29, _p$.t));
            return _p$;
          }, {
            e: undefined,
            t: undefined
          });
          return _el$63;
        })();
      }
    }), _el$5);
    _$setProp5(_el$5, "flexGrow", 1);
    _$insertNode4(_el$6, _$createTextNode3(`esc`));
    _$setProp5(_el$6, "flexShrink", 0);
    _$setProp5(_el$6, "onMouseUp", (event) => clickIdle(event, () => {
      if (editingField())
        commitFilterEdit();
      close();
    }));
    _$setProp5(_el$8, "flexGrow", 1);
    _$setProp5(_el$8, "minHeight", 0);
    _$setProp5(_el$8, "flexDirection", "column");
    _$setProp5(_el$8, "width", "100%");
    _$insert5(_el$8, _$createComponent4(Show4, {
      get when() {
        return page() === "settings";
      },
      get children() {
        var _el$9 = _$createElement5("scrollbox");
        _$use((value2) => {
          scroll = value2;
          value2.verticalScrollBar.resetVisibilityControl();
          value2.horizontalScrollBar.resetVisibilityControl();
        }, _el$9);
        _$setProp5(_el$9, "id", "skills-sider.options");
        _$setProp5(_el$9, "flexGrow", 1);
        _$setProp5(_el$9, "minHeight", 0);
        _$setProp5(_el$9, "width", "100%");
        _$setProp5(_el$9, "paddingX", 1);
        _$setProp5(_el$9, "scrollX", false);
        _$insert5(_el$9, _$createComponent4(For3, {
          each: OPTIONS,
          children: (option, index) => {
            const active = () => settingsIndex() === index();
            const invalid = () => conflict() && (option.key === "preview" || option.key === "mention");
            return [_$createComponent4(Show4, {
              get when() {
                return index() === 0 || OPTIONS[index() - 1].category !== option.category;
              },
              get children() {
                var _el$65 = _$createElement5("box"), _el$66 = _$createElement5("text"), _el$67 = _$createElement5("b");
                _$insertNode4(_el$65, _el$66);
                _$setProp5(_el$65, "paddingLeft", 3);
                _$setProp5(_el$65, "flexShrink", 0);
                _$insertNode4(_el$66, _el$67);
                _$insert5(_el$67, () => option.category);
                _$effect5((_p$) => {
                  var _v$30 = index() > 0 ? 1 : 0, _v$31 = theme().hue.accent[200];
                  _v$30 !== _p$.e && (_p$.e = _$setProp5(_el$65, "paddingTop", _v$30, _p$.e));
                  _v$31 !== _p$.t && (_p$.t = _$setProp5(_el$66, "fg", _v$31, _p$.t));
                  return _p$;
                }, {
                  e: undefined,
                  t: undefined
                });
                return _el$65;
              }
            }), (() => {
              var _el$68 = _$createElement5("box"), _el$69 = _$createElement5("text"), _el$70 = _$createElement5("text");
              _$insertNode4(_el$68, _el$69);
              _$insertNode4(_el$68, _el$70);
              _$setProp5(_el$68, "width", "100%");
              _$setProp5(_el$68, "flexDirection", "row");
              _$setProp5(_el$68, "columnGap", 1);
              _$setProp5(_el$68, "paddingLeft", 3);
              _$setProp5(_el$68, "paddingRight", 2);
              _$setProp5(_el$68, "height", 1);
              _$setProp5(_el$68, "flexShrink", 0);
              _$setProp5(_el$68, "onMouseMove", () => {
                if (!busy())
                  setSettingsIndex(index());
              });
              _$setProp5(_el$68, "onMouseDown", (event) => clickIdle(event, () => setSettingsIndex(index())));
              _$setProp5(_el$68, "onMouseUp", (event) => clickIdle(event, () => {
                setSettingsIndex(index());
                changeSettings(1, option);
              }));
              _$setProp5(_el$69, "flexShrink", 0);
              _$insert5(_el$69, () => option.label ?? option.key);
              _$setProp5(_el$70, "flexGrow", 1);
              _$setProp5(_el$70, "minWidth", 0);
              _$setProp5(_el$70, "height", 1);
              _$setProp5(_el$70, "flexShrink", 1);
              _$setProp5(_el$70, "wrapMode", "none");
              _$setProp5(_el$70, "truncate", true);
              _$setProp5(_el$70, "textAlign", "right");
              _$insert5(_el$70, () => String((option.labels ?? option.values)[option.values.indexOf(value(option.key))]));
              _$effect5((_p$) => {
                var _v$32 = `skills-sider.${option.key}`, _v$33 = active() ? selectedBg() : undefined, _v$34 = active() ? selectedFg() : theme().text.base, _v$35 = invalid() ? theme().text.feedback.error.base : active() ? selectedFg() : theme().text.muted;
                _v$32 !== _p$.e && (_p$.e = _$setProp5(_el$68, "id", _v$32, _p$.e));
                _v$33 !== _p$.t && (_p$.t = _$setProp5(_el$68, "backgroundColor", _v$33, _p$.t));
                _v$34 !== _p$.a && (_p$.a = _$setProp5(_el$69, "fg", _v$34, _p$.a));
                _v$35 !== _p$.o && (_p$.o = _$setProp5(_el$70, "fg", _v$35, _p$.o));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined,
                o: undefined
              });
              return _el$68;
            })()];
          }
        }));
        return _el$9;
      }
    }), null);
    _$insert5(_el$8, _$createComponent4(Show4, {
      get when() {
        return page() === "settings";
      },
      get children() {
        var _el$0 = _$createElement5("box"), _el$1 = _$createElement5("text");
        _$insertNode4(_el$0, _el$1);
        _$setProp5(_el$0, "height", 1);
        _$setProp5(_el$0, "flexShrink", 0);
        _$setProp5(_el$0, "paddingX", 4);
        _$setProp5(_el$1, "id", "manager-dialog.version");
        _$setProp5(_el$1, "width", "100%");
        _$setProp5(_el$1, "height", 1);
        _$setProp5(_el$1, "wrapMode", "none");
        _$setProp5(_el$1, "truncate", true);
        _$setProp5(_el$1, "textAlign", "right");
        _$insert5(_el$1, PLUGIN_VERSION_LABEL);
        _$effect5((_$p) => _$setProp5(_el$1, "fg", theme().text.muted, _$p));
        return _el$0;
      }
    }), null);
    _$insert5(_el$8, _$createComponent4(Show4, {
      get when() {
        return page() === "mcp";
      },
      get children() {
        var _el$10 = _$createElement5("box"), _el$11 = _$createElement5("box"), _el$12 = _$createElement5("text"), _el$13 = _$createElement5("scrollbox"), _el$17 = _$createElement5("box"), _el$18 = _$createElement5("text");
        _$insertNode4(_el$10, _el$11);
        _$insertNode4(_el$10, _el$13);
        _$setProp5(_el$10, "flexGrow", 1);
        _$setProp5(_el$10, "minHeight", 0);
        _$setProp5(_el$10, "flexDirection", "column");
        _$setProp5(_el$10, "width", "100%");
        _$insertNode4(_el$11, _el$12);
        _$setProp5(_el$11, "height", 1);
        _$setProp5(_el$11, "flexShrink", 0);
        _$setProp5(_el$11, "paddingLeft", 4);
        _$setProp5(_el$11, "paddingRight", 2);
        _$setProp5(_el$12, "width", "100%");
        _$setProp5(_el$12, "height", 1);
        _$setProp5(_el$12, "wrapMode", "none");
        _$setProp5(_el$12, "truncate", true);
        _$insert5(_el$12, mcpMeta);
        _$insertNode4(_el$13, _el$17);
        _$setProp5(_el$13, "flexGrow", 1);
        _$setProp5(_el$13, "minHeight", 0);
        _$setProp5(_el$13, "width", "100%");
        _$setProp5(_el$13, "paddingX", 1);
        _$setProp5(_el$13, "scrollX", false);
        _$insert5(_el$13, _$createComponent4(For3, {
          get each() {
            return visibleServers();
          },
          children: (server, index) => {
            const selected = () => currentMcpIndex() === index();
            const retryable = () => server.status.status === "failed" || server.status.status === "disabled";
            return (() => {
              var _el$71 = _$createElement5("box"), _el$72 = _$createElement5("text"), _el$74 = _$createElement5("text"), _el$75 = _$createElement5("text");
              _$insertNode4(_el$71, _el$72);
              _$insertNode4(_el$71, _el$74);
              _$insertNode4(_el$71, _el$75);
              _$setProp5(_el$71, "width", "100%");
              _$setProp5(_el$71, "height", 1);
              _$setProp5(_el$71, "flexShrink", 0);
              _$setProp5(_el$71, "flexDirection", "row");
              _$setProp5(_el$71, "columnGap", 1);
              _$setProp5(_el$71, "paddingLeft", 3);
              _$setProp5(_el$71, "paddingRight", 2);
              _$setProp5(_el$71, "onMouseMove", () => {
                if (!busy())
                  setMcpIndex(index());
              });
              _$setProp5(_el$71, "onMouseDown", (event) => clickIdle(event, () => setMcpIndex(index())));
              _$setProp5(_el$71, "onMouseUp", (event) => clickIdle(event, () => {
                setMcpIndex(index());
                activateMcpIndex(index());
              }));
              _$insertNode4(_el$72, _$createTextNode3(`\u2022`));
              _$setProp5(_el$72, "flexShrink", 0);
              _$setProp5(_el$74, "flexGrow", 1);
              _$setProp5(_el$74, "minWidth", 0);
              _$setProp5(_el$74, "height", 1);
              _$setProp5(_el$74, "flexShrink", 1);
              _$setProp5(_el$74, "wrapMode", "none");
              _$setProp5(_el$74, "truncate", true);
              _$insert5(_el$74, () => server.name);
              _$setProp5(_el$75, "flexShrink", 0);
              _$insert5(_el$75, _$createComponent4(Show4, {
                get when() {
                  return retryable();
                },
                get fallback() {
                  return statusLabel2(server.status.status);
                },
                get children() {
                  var _el$76 = _$createElement5("u");
                  _$insert5(_el$76, () => statusLabel2(server.status.status));
                  return _el$76;
                }
              }));
              _$effect5((_p$) => {
                var _v$36 = `manager-mcp.${server.name}`, _v$37 = selected() ? selectedBg() : undefined, _v$38 = selected() ? selectedFg() : serverStatusColor(server.status.status), _v$39 = selected() ? selectedFg() : serverNameColor(server.status.status), _v$40 = selected() ? selectedFg() : serverStatusColor(server.status.status);
                _v$36 !== _p$.e && (_p$.e = _$setProp5(_el$71, "id", _v$36, _p$.e));
                _v$37 !== _p$.t && (_p$.t = _$setProp5(_el$71, "backgroundColor", _v$37, _p$.t));
                _v$38 !== _p$.a && (_p$.a = _$setProp5(_el$72, "fg", _v$38, _p$.a));
                _v$39 !== _p$.o && (_p$.o = _$setProp5(_el$74, "fg", _v$39, _p$.o));
                _v$40 !== _p$.i && (_p$.i = _$setProp5(_el$75, "fg", _v$40, _p$.i));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined,
                o: undefined,
                i: undefined
              });
              return _el$71;
            })();
          }
        }), _el$17);
        _$insert5(_el$13, _$createComponent4(Show4, {
          get when() {
            return visibleServers().length === 0;
          },
          get children() {
            var _el$14 = _$createElement5("box"), _el$15 = _$createElement5("text");
            _$insertNode4(_el$14, _el$15);
            _$setProp5(_el$14, "id", "manager-mcp.empty-filter");
            _$setProp5(_el$14, "width", "100%");
            _$setProp5(_el$14, "height", 1);
            _$setProp5(_el$14, "flexShrink", 0);
            _$setProp5(_el$14, "paddingLeft", 3);
            _$setProp5(_el$14, "paddingRight", 2);
            _$insertNode4(_el$15, _$createTextNode3(`No MCP servers match current filters`));
            _$setProp5(_el$15, "height", 1);
            _$setProp5(_el$15, "width", "100%");
            _$setProp5(_el$15, "wrapMode", "none");
            _$setProp5(_el$15, "truncate", true);
            _$effect5((_$p) => _$setProp5(_el$15, "fg", theme().text.muted, _$p));
            return _el$14;
          }
        }), _el$17);
        _$insertNode4(_el$17, _el$18);
        _$setProp5(_el$17, "id", "manager-mcp.native");
        _$setProp5(_el$17, "width", "100%");
        _$setProp5(_el$17, "height", 1);
        _$setProp5(_el$17, "flexShrink", 0);
        _$setProp5(_el$17, "paddingLeft", 3);
        _$setProp5(_el$17, "paddingRight", 2);
        _$setProp5(_el$17, "onMouseMove", () => {
          if (!busy())
            setMcpIndex(visibleServers().length);
        });
        _$setProp5(_el$17, "onMouseDown", (event) => clickIdle(event, () => setMcpIndex(visibleServers().length)));
        _$setProp5(_el$17, "onMouseUp", (event) => clickIdle(event, () => {
          setMcpIndex(visibleServers().length);
          activateMcpIndex(visibleServers().length);
        }));
        _$insertNode4(_el$18, _$createTextNode3(`Open native MCP management`));
        _$setProp5(_el$18, "height", 1);
        _$setProp5(_el$18, "width", "100%");
        _$setProp5(_el$18, "wrapMode", "none");
        _$setProp5(_el$18, "truncate", true);
        _$effect5((_p$) => {
          var _v$ = theme().text.muted, _v$2 = currentMcpIndex() === visibleServers().length ? selectedBg() : undefined, _v$3 = currentMcpIndex() === visibleServers().length ? selectedFg() : theme().text.base;
          _v$ !== _p$.e && (_p$.e = _$setProp5(_el$12, "fg", _v$, _p$.e));
          _v$2 !== _p$.t && (_p$.t = _$setProp5(_el$17, "backgroundColor", _v$2, _p$.t));
          _v$3 !== _p$.a && (_p$.a = _$setProp5(_el$18, "fg", _v$3, _p$.a));
          return _p$;
        }, {
          e: undefined,
          t: undefined,
          a: undefined
        });
        return _el$10;
      }
    }), null);
    _$insert5(_el$8, _$createComponent4(Show4, {
      get when() {
        return page() === "filter";
      },
      get children() {
        var _el$20 = _$createElement5("box"), _el$21 = _$createElement5("box"), _el$22 = _$createElement5("text"), _el$24 = _$createElement5("text"), _el$25 = _$createElement5("box"), _el$26 = _$createElement5("text"), _el$28 = _$createElement5("box"), _el$29 = _$createElement5("text"), _el$31 = _$createElement5("text"), _el$32 = _$createElement5("box"), _el$33 = _$createElement5("text"), _el$35 = _$createElement5("box"), _el$36 = _$createElement5("text");
        _$insertNode4(_el$20, _el$21);
        _$insertNode4(_el$20, _el$25);
        _$insertNode4(_el$20, _el$28);
        _$insertNode4(_el$20, _el$32);
        _$insertNode4(_el$20, _el$35);
        _$setProp5(_el$20, "flexGrow", 1);
        _$setProp5(_el$20, "minHeight", 0);
        _$setProp5(_el$20, "flexDirection", "column");
        _$setProp5(_el$20, "width", "100%");
        _$setProp5(_el$20, "paddingX", 1);
        _$insertNode4(_el$21, _el$22);
        _$insertNode4(_el$21, _el$24);
        _$setProp5(_el$21, "id", "manager-filter.mcpStatus");
        _$setProp5(_el$21, "width", "100%");
        _$setProp5(_el$21, "flexDirection", "row");
        _$setProp5(_el$21, "columnGap", 1);
        _$setProp5(_el$21, "paddingLeft", 3);
        _$setProp5(_el$21, "paddingRight", 2);
        _$setProp5(_el$21, "height", 1);
        _$setProp5(_el$21, "flexShrink", 0);
        _$setProp5(_el$21, "onMouseMove", () => {
          if (!busy() && !editingField())
            setFilterIndex(0);
        });
        _$setProp5(_el$21, "onMouseDown", (event) => clickIdle(event, () => {
          if (editingField())
            commitFilterEdit();
          setFilterIndex(0);
        }));
        _$setProp5(_el$21, "onMouseUp", (event) => clickIdle(event, () => {
          if (editingField())
            commitFilterEdit();
          setFilterIndex(0);
          changeFilterRow(1, 0);
        }));
        _$insertNode4(_el$22, _$createTextNode3(`MCP status`));
        _$setProp5(_el$22, "flexShrink", 0);
        _$setProp5(_el$24, "flexGrow", 1);
        _$setProp5(_el$24, "minWidth", 0);
        _$setProp5(_el$24, "height", 1);
        _$setProp5(_el$24, "flexShrink", 1);
        _$setProp5(_el$24, "wrapMode", "none");
        _$setProp5(_el$24, "truncate", true);
        _$setProp5(_el$24, "textAlign", "right");
        _$insert5(_el$24, () => MCP_STATUS_FILTERS.find((item) => item.value === props.filters().mcpStatus)?.label ?? "All");
        _$insertNode4(_el$25, _el$26);
        _$setProp5(_el$25, "id", "manager-filter.mcpName");
        _$setProp5(_el$25, "width", "100%");
        _$setProp5(_el$25, "flexDirection", "row");
        _$setProp5(_el$25, "columnGap", 1);
        _$setProp5(_el$25, "paddingLeft", 3);
        _$setProp5(_el$25, "paddingRight", 2);
        _$setProp5(_el$25, "height", 1);
        _$setProp5(_el$25, "flexShrink", 0);
        _$setProp5(_el$25, "onMouseMove", () => {
          if (!busy() && !editingField())
            setFilterIndex(1);
        });
        _$setProp5(_el$25, "onMouseDown", (event) => clickIdle(event, () => {
          if (editingField() && editingField() !== "mcpName")
            commitFilterEdit();
          setFilterIndex(1);
        }));
        _$setProp5(_el$25, "onMouseUp", (event) => clickIdle(event, () => {
          if (editingField() === "mcpName")
            return;
          if (editingField())
            commitFilterEdit();
          setFilterIndex(1);
          beginFilterEdit("mcpName");
        }));
        _$insertNode4(_el$26, _$createTextNode3(`MCP name`));
        _$setProp5(_el$26, "flexShrink", 0);
        _$insert5(_el$25, _$createComponent4(Show4, {
          get when() {
            return editingField() === "mcpName";
          },
          get fallback() {
            return (() => {
              var _el$77 = _$createElement5("text");
              _$setProp5(_el$77, "flexGrow", 1);
              _$setProp5(_el$77, "minWidth", 0);
              _$setProp5(_el$77, "height", 1);
              _$setProp5(_el$77, "flexShrink", 1);
              _$setProp5(_el$77, "wrapMode", "none");
              _$setProp5(_el$77, "truncate", true);
              _$setProp5(_el$77, "textAlign", "right");
              _$insert5(_el$77, (() => {
                var _c$ = _$memo4(() => props.filters().mcpName.trim().length > 0);
                return () => _c$() ? props.filters().mcpName : "(all)";
              })());
              _$effect5((_$p) => _$setProp5(_el$77, "fg", filterValueFg(1), _$p));
              return _el$77;
            })();
          },
          get children() {
            return filterInput("mcpName");
          }
        }), null);
        _$insertNode4(_el$28, _el$29);
        _$insertNode4(_el$28, _el$31);
        _$setProp5(_el$28, "id", "manager-filter.skillSource");
        _$setProp5(_el$28, "width", "100%");
        _$setProp5(_el$28, "flexDirection", "row");
        _$setProp5(_el$28, "columnGap", 1);
        _$setProp5(_el$28, "paddingLeft", 3);
        _$setProp5(_el$28, "paddingRight", 2);
        _$setProp5(_el$28, "height", 1);
        _$setProp5(_el$28, "flexShrink", 0);
        _$setProp5(_el$28, "onMouseMove", () => {
          if (!busy() && !editingField())
            setFilterIndex(2);
        });
        _$setProp5(_el$28, "onMouseDown", (event) => clickIdle(event, () => {
          if (editingField())
            commitFilterEdit();
          setFilterIndex(2);
        }));
        _$setProp5(_el$28, "onMouseUp", (event) => clickIdle(event, () => {
          if (editingField())
            commitFilterEdit();
          setFilterIndex(2);
          changeFilterRow(1, 2);
        }));
        _$insertNode4(_el$29, _$createTextNode3(`SKILL source`));
        _$setProp5(_el$29, "flexShrink", 0);
        _$setProp5(_el$31, "flexGrow", 1);
        _$setProp5(_el$31, "minWidth", 0);
        _$setProp5(_el$31, "height", 1);
        _$setProp5(_el$31, "flexShrink", 1);
        _$setProp5(_el$31, "wrapMode", "none");
        _$setProp5(_el$31, "truncate", true);
        _$setProp5(_el$31, "textAlign", "right");
        _$insert5(_el$31, () => SKILL_SOURCE_FILTERS.find((item) => item.value === props.filters().skillSource)?.label ?? "All");
        _$insertNode4(_el$32, _el$33);
        _$setProp5(_el$32, "id", "manager-filter.skillName");
        _$setProp5(_el$32, "width", "100%");
        _$setProp5(_el$32, "flexDirection", "row");
        _$setProp5(_el$32, "columnGap", 1);
        _$setProp5(_el$32, "paddingLeft", 3);
        _$setProp5(_el$32, "paddingRight", 2);
        _$setProp5(_el$32, "height", 1);
        _$setProp5(_el$32, "flexShrink", 0);
        _$setProp5(_el$32, "onMouseMove", () => {
          if (!busy() && !editingField())
            setFilterIndex(3);
        });
        _$setProp5(_el$32, "onMouseDown", (event) => clickIdle(event, () => {
          if (editingField() && editingField() !== "skillName")
            commitFilterEdit();
          setFilterIndex(3);
        }));
        _$setProp5(_el$32, "onMouseUp", (event) => clickIdle(event, () => {
          if (editingField() === "skillName")
            return;
          if (editingField())
            commitFilterEdit();
          setFilterIndex(3);
          beginFilterEdit("skillName");
        }));
        _$insertNode4(_el$33, _$createTextNode3(`SKILL name`));
        _$setProp5(_el$33, "flexShrink", 0);
        _$insert5(_el$32, _$createComponent4(Show4, {
          get when() {
            return editingField() === "skillName";
          },
          get fallback() {
            return (() => {
              var _el$78 = _$createElement5("text");
              _$setProp5(_el$78, "flexGrow", 1);
              _$setProp5(_el$78, "minWidth", 0);
              _$setProp5(_el$78, "height", 1);
              _$setProp5(_el$78, "flexShrink", 1);
              _$setProp5(_el$78, "wrapMode", "none");
              _$setProp5(_el$78, "truncate", true);
              _$setProp5(_el$78, "textAlign", "right");
              _$insert5(_el$78, (() => {
                var _c$2 = _$memo4(() => props.filters().skillName.trim().length > 0);
                return () => _c$2() ? props.filters().skillName : "(all)";
              })());
              _$effect5((_$p) => _$setProp5(_el$78, "fg", filterValueFg(3), _$p));
              return _el$78;
            })();
          },
          get children() {
            return filterInput("skillName");
          }
        }), null);
        _$insertNode4(_el$35, _el$36);
        _$setProp5(_el$35, "id", "manager-filter.clear");
        _$setProp5(_el$35, "width", "100%");
        _$setProp5(_el$35, "flexDirection", "row");
        _$setProp5(_el$35, "paddingLeft", 3);
        _$setProp5(_el$35, "paddingRight", 2);
        _$setProp5(_el$35, "height", 1);
        _$setProp5(_el$35, "flexShrink", 0);
        _$setProp5(_el$35, "onMouseMove", () => {
          if (!busy() && !editingField())
            setFilterIndex(4);
        });
        _$setProp5(_el$35, "onMouseDown", (event) => clickIdle(event, () => {
          if (editingField())
            commitFilterEdit();
          setFilterIndex(4);
        }));
        _$setProp5(_el$35, "onMouseUp", (event) => clickIdle(event, () => {
          if (editingField())
            commitFilterEdit();
          setFilterIndex(4);
          clearFilters();
        }));
        _$insertNode4(_el$36, _$createTextNode3(`Clear filters`));
        _$setProp5(_el$36, "flexShrink", 0);
        _$effect5((_p$) => {
          var _v$4 = filterRowBg(0), _v$5 = filterLabelFg(0), _v$6 = filterValueFg(0), _v$7 = filterRowBg(1), _v$8 = filterLabelFg(1), _v$9 = filterRowBg(2), _v$0 = filterLabelFg(2), _v$1 = filterValueFg(2), _v$10 = filterRowBg(3), _v$11 = filterLabelFg(3), _v$12 = filterRowBg(4), _v$13 = filterLabelFg(4);
          _v$4 !== _p$.e && (_p$.e = _$setProp5(_el$21, "backgroundColor", _v$4, _p$.e));
          _v$5 !== _p$.t && (_p$.t = _$setProp5(_el$22, "fg", _v$5, _p$.t));
          _v$6 !== _p$.a && (_p$.a = _$setProp5(_el$24, "fg", _v$6, _p$.a));
          _v$7 !== _p$.o && (_p$.o = _$setProp5(_el$25, "backgroundColor", _v$7, _p$.o));
          _v$8 !== _p$.i && (_p$.i = _$setProp5(_el$26, "fg", _v$8, _p$.i));
          _v$9 !== _p$.n && (_p$.n = _$setProp5(_el$28, "backgroundColor", _v$9, _p$.n));
          _v$0 !== _p$.s && (_p$.s = _$setProp5(_el$29, "fg", _v$0, _p$.s));
          _v$1 !== _p$.h && (_p$.h = _$setProp5(_el$31, "fg", _v$1, _p$.h));
          _v$10 !== _p$.r && (_p$.r = _$setProp5(_el$32, "backgroundColor", _v$10, _p$.r));
          _v$11 !== _p$.d && (_p$.d = _$setProp5(_el$33, "fg", _v$11, _p$.d));
          _v$12 !== _p$.l && (_p$.l = _$setProp5(_el$35, "backgroundColor", _v$12, _p$.l));
          _v$13 !== _p$.u && (_p$.u = _$setProp5(_el$36, "fg", _v$13, _p$.u));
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
          u: undefined
        });
        return _el$20;
      }
    }), null);
    _$insert5(_el$8, _$createComponent4(Show4, {
      get when() {
        return page() === "skill";
      },
      get children() {
        var _el$38 = _$createElement5("box"), _el$39 = _$createElement5("box"), _el$40 = _$createElement5("text");
        _$insertNode4(_el$38, _el$39);
        _$setProp5(_el$38, "flexGrow", 1);
        _$setProp5(_el$38, "minHeight", 0);
        _$setProp5(_el$38, "flexDirection", "column");
        _$setProp5(_el$38, "width", "100%");
        _$insertNode4(_el$39, _el$40);
        _$setProp5(_el$39, "height", 1);
        _$setProp5(_el$39, "flexShrink", 0);
        _$setProp5(_el$39, "paddingLeft", 4);
        _$setProp5(_el$39, "paddingRight", 2);
        _$setProp5(_el$40, "id", "manager-skill.meta");
        _$setProp5(_el$40, "width", "100%");
        _$setProp5(_el$40, "height", 1);
        _$setProp5(_el$40, "wrapMode", "none");
        _$setProp5(_el$40, "truncate", true);
        _$insert5(_el$40, skillMeta);
        _$insert5(_el$38, _$createComponent4(Show4, {
          get when() {
            return subView().kind === "list";
          },
          get children() {
            var _el$41 = _$createElement5("scrollbox"), _el$45 = _$createElement5("box"), _el$46 = _$createElement5("text");
            _$insertNode4(_el$41, _el$45);
            _$setProp5(_el$41, "id", "manager-skill.list");
            _$setProp5(_el$41, "flexGrow", 1);
            _$setProp5(_el$41, "minHeight", 0);
            _$setProp5(_el$41, "width", "100%");
            _$setProp5(_el$41, "paddingX", 1);
            _$setProp5(_el$41, "scrollX", false);
            _$insert5(_el$41, _$createComponent4(For3, {
              get each() {
                return visibleSkills();
              },
              children: (skill, index) => {
                const selected = () => currentSkillIndex() === index();
                return (() => {
                  var _el$79 = _$createElement5("box"), _el$80 = _$createElement5("text"), _el$81 = _$createElement5("text"), _el$82 = _$createElement5("text");
                  _$insertNode4(_el$79, _el$80);
                  _$insertNode4(_el$79, _el$81);
                  _$insertNode4(_el$79, _el$82);
                  _$setProp5(_el$79, "width", "100%");
                  _$setProp5(_el$79, "height", 1);
                  _$setProp5(_el$79, "flexShrink", 0);
                  _$setProp5(_el$79, "flexDirection", "row");
                  _$setProp5(_el$79, "columnGap", 1);
                  _$setProp5(_el$79, "paddingLeft", 3);
                  _$setProp5(_el$79, "paddingRight", 2);
                  _$setProp5(_el$79, "onMouseMove", () => {
                    if (!busy())
                      setSkillIndex(index());
                  });
                  _$setProp5(_el$79, "onMouseDown", (event) => clickIdle(event, () => setSkillIndex(index())));
                  _$setProp5(_el$79, "onMouseUp", (event) => clickIdle(event, () => {
                    setSkillIndex(index());
                    openSkillDetail(skill.id);
                  }));
                  _$setProp5(_el$80, "flexGrow", 1);
                  _$setProp5(_el$80, "minWidth", 0);
                  _$setProp5(_el$80, "height", 1);
                  _$setProp5(_el$80, "flexShrink", 1);
                  _$setProp5(_el$80, "wrapMode", "none");
                  _$setProp5(_el$80, "truncate", true);
                  _$insert5(_el$80, () => skill.name ?? skill.id);
                  _$setProp5(_el$81, "width", 4);
                  _$setProp5(_el$81, "height", 1);
                  _$setProp5(_el$81, "flexShrink", 0);
                  _$setProp5(_el$81, "wrapMode", "none");
                  _$insert5(_el$81, () => sourceShortLabel(skill.source));
                  _$setProp5(_el$82, "height", 1);
                  _$setProp5(_el$82, "flexShrink", 0);
                  _$setProp5(_el$82, "wrapMode", "none");
                  _$setProp5(_el$82, "textAlign", "right");
                  _$insert5(_el$82, () => skillContentTokenText(skill));
                  _$effect5((_p$) => {
                    var _v$41 = `manager-skill.${skill.id}`, _v$42 = selected() ? selectedBg() : undefined, _v$43 = selected() ? selectedFg() : theme().text.base, _v$44 = selected() ? selectedFg() : theme().text.muted, _v$45 = skillTokenWidth(), _v$46 = selected() ? selectedFg() : theme().text.muted;
                    _v$41 !== _p$.e && (_p$.e = _$setProp5(_el$79, "id", _v$41, _p$.e));
                    _v$42 !== _p$.t && (_p$.t = _$setProp5(_el$79, "backgroundColor", _v$42, _p$.t));
                    _v$43 !== _p$.a && (_p$.a = _$setProp5(_el$80, "fg", _v$43, _p$.a));
                    _v$44 !== _p$.o && (_p$.o = _$setProp5(_el$81, "fg", _v$44, _p$.o));
                    _v$45 !== _p$.i && (_p$.i = _$setProp5(_el$82, "width", _v$45, _p$.i));
                    _v$46 !== _p$.n && (_p$.n = _$setProp5(_el$82, "fg", _v$46, _p$.n));
                    return _p$;
                  }, {
                    e: undefined,
                    t: undefined,
                    a: undefined,
                    o: undefined,
                    i: undefined,
                    n: undefined
                  });
                  return _el$79;
                })();
              }
            }), _el$45);
            _$insert5(_el$41, _$createComponent4(Show4, {
              get when() {
                return visibleSkills().length === 0;
              },
              get children() {
                var _el$42 = _$createElement5("box"), _el$43 = _$createElement5("text");
                _$insertNode4(_el$42, _el$43);
                _$setProp5(_el$42, "id", "manager-skill.empty-filter");
                _$setProp5(_el$42, "width", "100%");
                _$setProp5(_el$42, "height", 1);
                _$setProp5(_el$42, "flexShrink", 0);
                _$setProp5(_el$42, "paddingLeft", 3);
                _$setProp5(_el$42, "paddingRight", 2);
                _$insertNode4(_el$43, _$createTextNode3(`No skills match current filters`));
                _$setProp5(_el$43, "height", 1);
                _$setProp5(_el$43, "width", "100%");
                _$setProp5(_el$43, "wrapMode", "none");
                _$setProp5(_el$43, "truncate", true);
                _$effect5((_$p) => _$setProp5(_el$43, "fg", theme().text.muted, _$p));
                return _el$42;
              }
            }), _el$45);
            _$insertNode4(_el$45, _el$46);
            _$setProp5(_el$45, "id", "manager-skill.add");
            _$setProp5(_el$45, "width", "100%");
            _$setProp5(_el$45, "height", 1);
            _$setProp5(_el$45, "flexShrink", 0);
            _$setProp5(_el$45, "paddingLeft", 3);
            _$setProp5(_el$45, "paddingRight", 2);
            _$setProp5(_el$45, "onMouseMove", () => {
              if (!busy())
                setSkillIndex(visibleSkills().length);
            });
            _$setProp5(_el$45, "onMouseDown", (event) => clickIdle(event, () => setSkillIndex(visibleSkills().length)));
            _$setProp5(_el$45, "onMouseUp", (event) => clickIdle(event, () => {
              setSkillIndex(visibleSkills().length);
              enterAdd();
            }));
            _$insertNode4(_el$46, _$createTextNode3(`+ Import skill from local directory\u2026`));
            _$setProp5(_el$46, "height", 1);
            _$setProp5(_el$46, "width", "100%");
            _$setProp5(_el$46, "wrapMode", "none");
            _$setProp5(_el$46, "truncate", true);
            _$effect5((_p$) => {
              var _v$14 = currentSkillIndex() === visibleSkills().length ? selectedBg() : undefined, _v$15 = currentSkillIndex() === visibleSkills().length ? selectedFg() : theme().text.base;
              _v$14 !== _p$.e && (_p$.e = _$setProp5(_el$45, "backgroundColor", _v$14, _p$.e));
              _v$15 !== _p$.t && (_p$.t = _$setProp5(_el$46, "fg", _v$15, _p$.t));
              return _p$;
            }, {
              e: undefined,
              t: undefined
            });
            return _el$41;
          }
        }), null);
        _$insert5(_el$38, _$createComponent4(Show4, {
          get when() {
            return _$memo4(() => subView().kind === "detail")() ? detailRow() : undefined;
          },
          children: (row) => {
            const item = () => row();
            const tokenText = () => skillTokenText(item());
            const backIndex = () => item().deletable ? 1 : 0;
            return (() => {
              var _el$83 = _$createElement5("box"), _el$84 = _$createElement5("text"), _el$85 = _$createElement5("b"), _el$86 = _$createElement5("text"), _el$87 = _$createElement5("text"), _el$88 = _$createElement5("text"), _el$89 = _$createElement5("text"), _el$92 = _$createElement5("box"), _el$96 = _$createElement5("box"), _el$97 = _$createElement5("text");
              _$insertNode4(_el$83, _el$84);
              _$insertNode4(_el$83, _el$86);
              _$insertNode4(_el$83, _el$87);
              _$insertNode4(_el$83, _el$88);
              _$insertNode4(_el$83, _el$89);
              _$insertNode4(_el$83, _el$92);
              _$setProp5(_el$83, "flexGrow", 1);
              _$setProp5(_el$83, "minHeight", 0);
              _$setProp5(_el$83, "flexDirection", "column");
              _$setProp5(_el$83, "width", "100%");
              _$setProp5(_el$83, "paddingLeft", 4);
              _$setProp5(_el$83, "paddingRight", 2);
              _$insertNode4(_el$84, _el$85);
              _$setProp5(_el$84, "height", 1);
              _$setProp5(_el$84, "wrapMode", "none");
              _$setProp5(_el$84, "truncate", true);
              _$insert5(_el$85, () => `name: ${item().name ?? "-"}`);
              _$setProp5(_el$86, "height", 1);
              _$setProp5(_el$86, "wrapMode", "none");
              _$setProp5(_el$86, "truncate", true);
              _$insert5(_el$86, () => `source: ${sourceFullLabel(item().source)}`);
              _$setProp5(_el$87, "height", 1);
              _$setProp5(_el$87, "wrapMode", "none");
              _$setProp5(_el$87, "truncate", true);
              _$insert5(_el$87, () => `path: ${item().path ?? "-"}`);
              _$setProp5(_el$88, "height", 1);
              _$setProp5(_el$88, "wrapMode", "none");
              _$setProp5(_el$88, "truncate", true);
              _$insert5(_el$88, () => `tokens: ${tokenText()} (list entry estimate)`);
              _$setProp5(_el$89, "height", 1);
              _$setProp5(_el$89, "wrapMode", "none");
              _$setProp5(_el$89, "truncate", true);
              _$insert5(_el$89, () => `model-visible: ${item().modelVisible === false ? "no" : "yes"}`);
              _$insert5(_el$83, _$createComponent4(Show4, {
                get when() {
                  return !item().deletable;
                },
                get children() {
                  var _el$90 = _$createElement5("text");
                  _$insertNode4(_el$90, _$createTextNode3(`Read-only skill \xB7 only local proj/user skills can be moved to trash`));
                  _$setProp5(_el$90, "height", 1);
                  _$setProp5(_el$90, "wrapMode", "none");
                  _$setProp5(_el$90, "truncate", true);
                  _$effect5((_$p) => _$setProp5(_el$90, "fg", theme().text.muted, _$p));
                  return _el$90;
                }
              }), _el$92);
              _$insertNode4(_el$92, _el$96);
              _$setProp5(_el$92, "flexDirection", "row");
              _$setProp5(_el$92, "gap", 2);
              _$setProp5(_el$92, "paddingTop", 1);
              _$setProp5(_el$92, "flexShrink", 0);
              _$insert5(_el$92, _$createComponent4(Show4, {
                get when() {
                  return item().deletable;
                },
                get children() {
                  var _el$93 = _$createElement5("box"), _el$94 = _$createElement5("text");
                  _$insertNode4(_el$93, _el$94);
                  _$setProp5(_el$93, "id", "manager-skill.detail.trash");
                  _$setProp5(_el$93, "height", 1);
                  _$setProp5(_el$93, "flexShrink", 0);
                  _$setProp5(_el$93, "paddingX", 1);
                  _$setProp5(_el$93, "onMouseMove", () => {
                    if (!busy())
                      setDetailChoice(0);
                  });
                  _$setProp5(_el$93, "onMouseDown", (event) => clickIdle(event, () => setDetailChoice(0)));
                  _$setProp5(_el$93, "onMouseUp", (event) => clickIdle(event, () => {
                    setDetailChoice(0);
                    enterConfirmTrash(item().id);
                  }));
                  _$insertNode4(_el$94, _$createTextNode3(`Move to trash`));
                  _$effect5((_p$) => {
                    var _v$47 = actionBg(currentDetailChoice() === 0), _v$48 = actionFg(currentDetailChoice() === 0);
                    _v$47 !== _p$.e && (_p$.e = _$setProp5(_el$93, "backgroundColor", _v$47, _p$.e));
                    _v$48 !== _p$.t && (_p$.t = _$setProp5(_el$94, "fg", _v$48, _p$.t));
                    return _p$;
                  }, {
                    e: undefined,
                    t: undefined
                  });
                  return _el$93;
                }
              }), _el$96);
              _$insertNode4(_el$96, _el$97);
              _$setProp5(_el$96, "id", "manager-skill.detail.back");
              _$setProp5(_el$96, "height", 1);
              _$setProp5(_el$96, "flexShrink", 0);
              _$setProp5(_el$96, "paddingX", 1);
              _$setProp5(_el$96, "onMouseMove", () => {
                if (!busy())
                  setDetailChoice(backIndex());
              });
              _$setProp5(_el$96, "onMouseDown", (event) => clickIdle(event, () => setDetailChoice(backIndex())));
              _$setProp5(_el$96, "onMouseUp", (event) => clickIdle(event, () => {
                setDetailChoice(backIndex());
                backToList();
              }));
              _$insertNode4(_el$97, _$createTextNode3(`Back`));
              _$effect5((_p$) => {
                var _v$49 = theme().text.base, _v$50 = theme().text.muted, _v$51 = theme().text.muted, _v$52 = theme().text.muted, _v$53 = theme().text.muted, _v$54 = actionBg(currentDetailChoice() === backIndex()), _v$55 = actionFg(currentDetailChoice() === backIndex());
                _v$49 !== _p$.e && (_p$.e = _$setProp5(_el$84, "fg", _v$49, _p$.e));
                _v$50 !== _p$.t && (_p$.t = _$setProp5(_el$86, "fg", _v$50, _p$.t));
                _v$51 !== _p$.a && (_p$.a = _$setProp5(_el$87, "fg", _v$51, _p$.a));
                _v$52 !== _p$.o && (_p$.o = _$setProp5(_el$88, "fg", _v$52, _p$.o));
                _v$53 !== _p$.i && (_p$.i = _$setProp5(_el$89, "fg", _v$53, _p$.i));
                _v$54 !== _p$.n && (_p$.n = _$setProp5(_el$96, "backgroundColor", _v$54, _p$.n));
                _v$55 !== _p$.s && (_p$.s = _$setProp5(_el$97, "fg", _v$55, _p$.s));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined,
                o: undefined,
                i: undefined,
                n: undefined,
                s: undefined
              });
              return _el$83;
            })();
          }
        }), null);
        _$insert5(_el$38, _$createComponent4(Show4, {
          get when() {
            return _$memo4(() => subView().kind === "confirm-trash")() ? confirmRow() : undefined;
          },
          children: (row) => {
            const item = () => row();
            return (() => {
              var _el$99 = _$createElement5("box"), _el$100 = _$createElement5("text"), _el$101 = _$createElement5("b"), _el$102 = _$createElement5("text"), _el$103 = _$createElement5("text"), _el$105 = _$createElement5("box"), _el$106 = _$createElement5("box"), _el$107 = _$createElement5("text"), _el$109 = _$createElement5("box"), _el$110 = _$createElement5("text");
              _$insertNode4(_el$99, _el$100);
              _$insertNode4(_el$99, _el$102);
              _$insertNode4(_el$99, _el$103);
              _$insertNode4(_el$99, _el$105);
              _$setProp5(_el$99, "flexGrow", 1);
              _$setProp5(_el$99, "minHeight", 0);
              _$setProp5(_el$99, "flexDirection", "column");
              _$setProp5(_el$99, "width", "100%");
              _$setProp5(_el$99, "paddingLeft", 4);
              _$setProp5(_el$99, "paddingRight", 2);
              _$insertNode4(_el$100, _el$101);
              _$setProp5(_el$100, "height", 1);
              _$setProp5(_el$100, "wrapMode", "none");
              _$setProp5(_el$100, "truncate", true);
              _$insert5(_el$101, () => `Move to trash: ${item().name ?? item().id}`);
              _$setProp5(_el$102, "height", 1);
              _$setProp5(_el$102, "wrapMode", "none");
              _$setProp5(_el$102, "truncate", true);
              _$insert5(_el$102, () => `from: ${dirname(item().path ?? "")}`);
              _$insertNode4(_el$103, _$createTextNode3(`Move it back into the skills folder to restore.`));
              _$setProp5(_el$103, "height", 1);
              _$setProp5(_el$103, "wrapMode", "none");
              _$setProp5(_el$103, "truncate", true);
              _$insertNode4(_el$105, _el$106);
              _$insertNode4(_el$105, _el$109);
              _$setProp5(_el$105, "flexDirection", "row");
              _$setProp5(_el$105, "gap", 2);
              _$setProp5(_el$105, "paddingTop", 1);
              _$setProp5(_el$105, "flexShrink", 0);
              _$insertNode4(_el$106, _el$107);
              _$setProp5(_el$106, "id", "manager-skill.trash.cancel");
              _$setProp5(_el$106, "height", 1);
              _$setProp5(_el$106, "flexShrink", 0);
              _$setProp5(_el$106, "paddingX", 1);
              _$setProp5(_el$106, "onMouseMove", () => {
                if (!busy())
                  setConfirmChoice(0);
              });
              _$setProp5(_el$106, "onMouseDown", (event) => clickIdle(event, () => setConfirmChoice(0)));
              _$setProp5(_el$106, "onMouseUp", (event) => clickIdle(event, () => {
                setConfirmChoice(0);
                backToList();
              }));
              _$insertNode4(_el$107, _$createTextNode3(`Cancel`));
              _$insertNode4(_el$109, _el$110);
              _$setProp5(_el$109, "id", "manager-skill.trash.confirm");
              _$setProp5(_el$109, "height", 1);
              _$setProp5(_el$109, "flexShrink", 0);
              _$setProp5(_el$109, "paddingX", 1);
              _$setProp5(_el$109, "onMouseMove", () => {
                if (!busy())
                  setConfirmChoice(1);
              });
              _$setProp5(_el$109, "onMouseDown", (event) => clickIdle(event, () => setConfirmChoice(1)));
              _$setProp5(_el$109, "onMouseUp", (event) => clickIdle(event, () => {
                setConfirmChoice(1);
                runTrash();
              }));
              _$insertNode4(_el$110, _$createTextNode3(`Move to trash`));
              _$effect5((_p$) => {
                var _v$56 = theme().text.base, _v$57 = theme().text.muted, _v$58 = theme().text.muted, _v$59 = actionBg(confirmChoice() === 0), _v$60 = actionFg(confirmChoice() === 0), _v$61 = actionBg(confirmChoice() === 1), _v$62 = actionFg(confirmChoice() === 1);
                _v$56 !== _p$.e && (_p$.e = _$setProp5(_el$100, "fg", _v$56, _p$.e));
                _v$57 !== _p$.t && (_p$.t = _$setProp5(_el$102, "fg", _v$57, _p$.t));
                _v$58 !== _p$.a && (_p$.a = _$setProp5(_el$103, "fg", _v$58, _p$.a));
                _v$59 !== _p$.o && (_p$.o = _$setProp5(_el$106, "backgroundColor", _v$59, _p$.o));
                _v$60 !== _p$.i && (_p$.i = _$setProp5(_el$107, "fg", _v$60, _p$.i));
                _v$61 !== _p$.n && (_p$.n = _$setProp5(_el$109, "backgroundColor", _v$61, _p$.n));
                _v$62 !== _p$.s && (_p$.s = _$setProp5(_el$110, "fg", _v$62, _p$.s));
                return _p$;
              }, {
                e: undefined,
                t: undefined,
                a: undefined,
                o: undefined,
                i: undefined,
                n: undefined,
                s: undefined
              });
              return _el$99;
            })();
          }
        }), null);
        _$insert5(_el$38, _$createComponent4(Show4, {
          get when() {
            return subView().kind === "add";
          },
          get children() {
            var _el$48 = _$createElement5("box"), _el$49 = _$createElement5("text"), _el$52 = _$createElement5("box"), _el$53 = _$createElement5("text"), _el$54 = _$createElement5("box"), _el$55 = _$createElement5("box"), _el$56 = _$createElement5("text"), _el$58 = _$createElement5("box"), _el$59 = _$createElement5("text");
            _$insertNode4(_el$48, _el$49);
            _$insertNode4(_el$48, _el$52);
            _$insertNode4(_el$48, _el$54);
            _$setProp5(_el$48, "flexGrow", 1);
            _$setProp5(_el$48, "minHeight", 0);
            _$setProp5(_el$48, "flexDirection", "column");
            _$setProp5(_el$48, "width", "100%");
            _$setProp5(_el$48, "paddingLeft", 4);
            _$setProp5(_el$48, "paddingRight", 2);
            _$insertNode4(_el$49, _$createTextNode3(`Source directory (absolute path or ~/)`));
            _$setProp5(_el$49, "height", 1);
            _$setProp5(_el$49, "wrapMode", "none");
            _$setProp5(_el$49, "truncate", true);
            _$insert5(_el$48, _$createComponent4(Show4, {
              get when() {
                return addField() === "path";
              },
              get fallback() {
                return (() => {
                  var _el$112 = _$createElement5("text");
                  _$setProp5(_el$112, "height", 1);
                  _$setProp5(_el$112, "width", "100%");
                  _$setProp5(_el$112, "wrapMode", "none");
                  _$setProp5(_el$112, "truncate", true);
                  _$insert5(_el$112, pathInput);
                  _$effect5((_$p) => _$setProp5(_el$112, "fg", theme().text.muted, _$p));
                  return _el$112;
                })();
              },
              get children() {
                var _el$51 = _$createElement5("input");
                _$use((value2) => {
                  queueMicrotask(() => {
                    if (!value2.isDestroyed)
                      value2.focus();
                  });
                }, _el$51);
                _$setProp5(_el$51, "id", "manager-skill.add-input");
                _$setProp5(_el$51, "placeholder", "Absolute path or ~/...");
                _$setProp5(_el$51, "width", "100%");
                _$setProp5(_el$51, "onInput", (value2) => {
                  if (!busy())
                    setPathInput(value2);
                });
                _$effect5((_$p) => _$setProp5(_el$51, "value", pathInput(), _$p));
                return _el$51;
              }
            }), _el$52);
            _$insertNode4(_el$52, _el$53);
            _$setProp5(_el$52, "id", "manager-skill.add-scope");
            _$setProp5(_el$52, "height", 1);
            _$setProp5(_el$52, "flexShrink", 0);
            _$setProp5(_el$52, "paddingX", 1);
            _$setProp5(_el$52, "onMouseDown", (event) => clickIdle(event, () => setAddField("scope")));
            _$setProp5(_el$52, "onMouseUp", (event) => clickIdle(event, () => {
              setAddField("scope");
              toggleAddScope();
            }));
            _$insert5(_el$53, () => addScope() === "project" ? "Scope: Project (.opencode/skills)" : "Scope: User (~/.config/opencode/skills)");
            _$insertNode4(_el$54, _el$55);
            _$insertNode4(_el$54, _el$58);
            _$setProp5(_el$54, "flexDirection", "row");
            _$setProp5(_el$54, "gap", 2);
            _$setProp5(_el$54, "paddingTop", 1);
            _$setProp5(_el$54, "flexShrink", 0);
            _$insertNode4(_el$55, _el$56);
            _$setProp5(_el$55, "id", "manager-skill.add-submit");
            _$setProp5(_el$55, "height", 1);
            _$setProp5(_el$55, "flexShrink", 0);
            _$setProp5(_el$55, "paddingX", 1);
            _$setProp5(_el$55, "onMouseDown", (event) => clickIdle(event, () => setAddField("submit")));
            _$setProp5(_el$55, "onMouseUp", (event) => clickIdle(event, () => {
              setAddField("submit");
              submitImport();
            }));
            _$insertNode4(_el$56, _$createTextNode3(`Import`));
            _$insertNode4(_el$58, _el$59);
            _$setProp5(_el$58, "id", "manager-skill.add-cancel");
            _$setProp5(_el$58, "height", 1);
            _$setProp5(_el$58, "flexShrink", 0);
            _$setProp5(_el$58, "paddingX", 1);
            _$setProp5(_el$58, "onMouseDown", (event) => clickIdle(event, () => setAddField("cancel")));
            _$setProp5(_el$58, "onMouseUp", (event) => clickIdle(event, () => {
              setAddField("cancel");
              backToList();
            }));
            _$insertNode4(_el$59, _$createTextNode3(`Cancel`));
            _$effect5((_p$) => {
              var _v$16 = theme().text.base, _v$17 = actionBg(addField() === "scope"), _v$18 = actionFg(addField() === "scope"), _v$19 = actionBg(addField() === "submit"), _v$20 = actionFg(addField() === "submit"), _v$21 = actionBg(addField() === "cancel"), _v$22 = actionFg(addField() === "cancel");
              _v$16 !== _p$.e && (_p$.e = _$setProp5(_el$49, "fg", _v$16, _p$.e));
              _v$17 !== _p$.t && (_p$.t = _$setProp5(_el$52, "backgroundColor", _v$17, _p$.t));
              _v$18 !== _p$.a && (_p$.a = _$setProp5(_el$53, "fg", _v$18, _p$.a));
              _v$19 !== _p$.o && (_p$.o = _$setProp5(_el$55, "backgroundColor", _v$19, _p$.o));
              _v$20 !== _p$.i && (_p$.i = _$setProp5(_el$56, "fg", _v$20, _p$.i));
              _v$21 !== _p$.n && (_p$.n = _$setProp5(_el$58, "backgroundColor", _v$21, _p$.n));
              _v$22 !== _p$.s && (_p$.s = _$setProp5(_el$59, "fg", _v$22, _p$.s));
              return _p$;
            }, {
              e: undefined,
              t: undefined,
              a: undefined,
              o: undefined,
              i: undefined,
              n: undefined,
              s: undefined
            });
            return _el$48;
          }
        }), null);
        _$effect5((_$p) => _$setProp5(_el$40, "fg", theme().text.muted, _$p));
        return _el$38;
      }
    }), null);
    _$insertNode4(_el$61, _el$62);
    _$setProp5(_el$61, "flexShrink", 0);
    _$setProp5(_el$61, "paddingX", 4);
    _$setProp5(_el$62, "id", "manager-dialog.footer");
    _$setProp5(_el$62, "width", "100%");
    _$setProp5(_el$62, "height", 1);
    _$setProp5(_el$62, "wrapMode", "none");
    _$setProp5(_el$62, "truncate", true);
    _$insert5(_el$62, () => footer().text);
    _$effect5((_p$) => {
      var _v$23 = Math.max(1, Math.min(24, dims().height - 4)), _v$24 = dims().height < 12 ? 0 : 1, _v$25 = theme().background.base, _v$26 = theme().text.muted, _v$27 = footer().color;
      _v$23 !== _p$.e && (_p$.e = _$setProp5(_el$3, "height", _v$23, _p$.e));
      _v$24 !== _p$.t && (_p$.t = _$setProp5(_el$3, "gap", _v$24, _p$.t));
      _v$25 !== _p$.a && (_p$.a = _$setProp5(_el$3, "backgroundColor", _v$25, _p$.a));
      _v$26 !== _p$.o && (_p$.o = _$setProp5(_el$6, "fg", _v$26, _p$.o));
      _v$27 !== _p$.i && (_p$.i = _$setProp5(_el$62, "fg", _v$27, _p$.i));
      return _p$;
    }, {
      e: undefined,
      t: undefined,
      a: undefined,
      o: undefined,
      i: undefined
    });
    return _el$3;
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

// src/skill-admin.ts
import { randomBytes } from "crypto";
import { constants } from "fs";
import {
  copyFile as nodeCopyFile,
  lstat as nodeLstat,
  mkdir as nodeMkdir,
  readdir as nodeReaddir,
  realpath as nodeRealpath,
  rename as nodeRename,
  rm as nodeRm,
  stat as nodeStat
} from "fs/promises";
import { homedir as homedir3 } from "os";
import { basename, dirname as dirname2, isAbsolute, join, relative, resolve, sep } from "path";
var SKILL_IMPORT_LIMITS = {
  maxFiles: 500,
  maxEntries: 1500,
  maxTotalBytes: 5 * 1024 * 1024,
  maxFileBytes: 4 * 1024 * 1024,
  maxDepth: 12
};
var INTERNAL_ROOT_ERROR = "Internal error: skill directory root could not be resolved";
var MAX_TRASH_NAME_ATTEMPTS = 1000;
var STAGING_DIR_NAME_PATTERN = /^[0-9a-f]{16}$/;

class AdminError extends Error {
}
var defaultFs = {
  lstat: (target) => nodeLstat(target),
  stat: (target) => nodeStat(target),
  realpath: (target) => nodeRealpath(target),
  mkdir: async (target, options) => {
    if (options.recursive)
      await nodeMkdir(target, { mode: options.mode, recursive: true });
    else
      await nodeMkdir(target, { mode: options.mode });
  },
  readdir: async (target) => await nodeReaddir(target, { withFileTypes: true }),
  copyFile: async (source, destination, mode) => {
    await nodeCopyFile(source, destination, mode);
  },
  rename: async (oldPath, newPath) => {
    await nodeRename(oldPath, newPath);
  },
  rm: async (target, options) => {
    await nodeRm(target, { recursive: options.recursive, force: options.force });
  }
};
function getFs(deps) {
  const overrides = deps?.fs;
  if (!overrides)
    return defaultFs;
  return {
    lstat: overrides.lstat ?? defaultFs.lstat,
    stat: overrides.stat ?? defaultFs.stat,
    realpath: overrides.realpath ?? defaultFs.realpath,
    mkdir: overrides.mkdir ?? defaultFs.mkdir,
    readdir: overrides.readdir ?? defaultFs.readdir,
    copyFile: overrides.copyFile ?? defaultFs.copyFile,
    rename: overrides.rename ?? defaultFs.rename,
    rm: overrides.rm ?? defaultFs.rm
  };
}
function errorCode(error) {
  if (error && typeof error === "object" && "code" in error) {
    const code = error.code;
    return typeof code === "string" ? code : undefined;
  }
  return;
}
function toFriendlyError(error) {
  if (error instanceof AdminError)
    return error.message;
  if (error instanceof Error) {
    const code = errorCode(error);
    if (code && !error.message.includes(code))
      return `${error.message} (${code})`;
    return error.message;
  }
  return String(error);
}
function fail(error) {
  return { ok: false, error };
}
function resolveHomeInput(homeDir, deps) {
  return homeDir ?? deps?.homeDir ?? homedir3();
}
function normCase2(value) {
  return process.platform === "win32" ? value.toLowerCase() : value;
}
function isSamePath2(a, b) {
  return normCase2(resolve(a)) === normCase2(resolve(b));
}
function isStrictlyInside(child, parent) {
  const rel = relative(normCase2(resolve(parent)), normCase2(resolve(child)));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}
function validateSkillDirName(name) {
  if (typeof name !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(name)) {
    return `Invalid skill directory name: ${JSON.stringify(name)}`;
  }
  if (name.includes(".."))
    return `Invalid skill directory name (contains ".."): ${name}`;
  if (name.endsWith("."))
    return `Invalid skill directory name (trailing dot): ${name}`;
  const windowsBase = name.split(".")[0].toUpperCase();
  if (windowsBase === "CON" || windowsBase === "PRN" || windowsBase === "AUX" || windowsBase === "NUL" || /^COM[1-9]$/.test(windowsBase) || /^LPT[1-9]$/.test(windowsBase)) {
    return `Invalid skill directory name (reserved on Windows): ${name}`;
  }
  return null;
}
async function lstatOrNull(fsOps, target) {
  try {
    return await fsOps.lstat(target);
  } catch (error) {
    if (errorCode(error) === "ENOENT")
      return null;
    throw error;
  }
}
async function ensureRealDirUnder(fsOps, parentReal, name, opts) {
  const parentAbs = resolve(parentReal);
  const candidate = join(parentAbs, name);
  if (!isSamePath2(dirname2(candidate), parentAbs)) {
    throw new AdminError(`Refusing invalid directory name under ${parentAbs}: ${name}`);
  }
  let info = await lstatOrNull(fsOps, candidate);
  if (!info) {
    if (!opts.create)
      return null;
    try {
      await fsOps.mkdir(candidate, { mode: opts.mode, recursive: false });
    } catch (error) {
      if (errorCode(error) !== "EEXIST")
        throw error;
    }
    info = await fsOps.lstat(candidate);
  }
  if (info.isSymbolicLink()) {
    if (opts.forbidSymlink)
      throw new AdminError(`Refusing symlink directory: ${candidate}`);
  } else if (!info.isDirectory()) {
    throw new AdminError(`Not a directory: ${candidate}`);
  }
  const real = await fsOps.realpath(candidate);
  const realInfo = await fsOps.stat(real);
  if (!realInfo.isDirectory())
    throw new AdminError(`Not a directory: ${real}`);
  if (!isStrictlyInside(real, parentAbs)) {
    throw new AdminError(`Refusing directory outside parent: ${real}`);
  }
  if (!opts.allowParentSymlinkEscape && !isSamePath2(dirname2(real), parentAbs)) {
    throw new AdminError(`Refusing directory that is not a direct child of parent: ${real}`);
  }
  return real;
}
async function resolveRealDirectory(fsOps, input, label) {
  let real;
  try {
    real = await fsOps.realpath(input);
  } catch (error) {
    throw new AdminError(`${label} could not be resolved: ${toFriendlyError(error)}`);
  }
  let info;
  try {
    info = await fsOps.stat(real);
  } catch (error) {
    throw new AdminError(`${label} could not be inspected: ${toFriendlyError(error)}`);
  }
  if (!info.isDirectory())
    throw new AdminError(`${label} is not a directory: ${input}`);
  return real;
}
async function resolveSkillRoots(opts) {
  try {
    const fsOps = getFs(opts.deps);
    const create = opts.create === true;
    const createsScope = (scope) => create && (opts.createScopes === undefined || opts.createScopes.includes(scope));
    const createProject = createsScope("project");
    const createUser = createsScope("user");
    if (typeof opts.workspaceDirectory !== "string" || !isAbsolute(opts.workspaceDirectory)) {
      throw new AdminError("Workspace directory must be an absolute path");
    }
    const workspaceReal = await resolveRealDirectory(fsOps, opts.workspaceDirectory, "Workspace directory");
    const homeReal = await resolveRealDirectory(fsOps, resolveHomeInput(opts.homeDir, opts.deps), "Home directory");
    const roots = {
      workspaceReal,
      homeReal,
      projectSkillsRoot: null,
      projectStagingRoot: null,
      projectTrashRoot: null,
      userConfigRoot: null,
      userSkillsRoot: null,
      userStagingRoot: null,
      userTrashRoot: null
    };
    const projectBase = await ensureRealDirUnder(fsOps, workspaceReal, ".opencode", {
      mode: 493,
      forbidSymlink: true,
      create: createProject,
      allowParentSymlinkEscape: false
    });
    if (projectBase !== null) {
      const projectSkills = await ensureRealDirUnder(fsOps, projectBase, "skills", {
        mode: 493,
        forbidSymlink: true,
        create: createProject,
        allowParentSymlinkEscape: false
      });
      if (projectSkills !== null) {
        if (!isStrictlyInside(projectSkills, workspaceReal)) {
          throw new AdminError(`Refusing project skills root outside workspace: ${projectSkills}`);
        }
        roots.projectSkillsRoot = projectSkills;
      }
      const projectStaging = await ensureRealDirUnder(fsOps, projectBase, ".skill-staging", {
        mode: 493,
        forbidSymlink: true,
        create: createProject,
        allowParentSymlinkEscape: false
      });
      if (projectStaging !== null) {
        if (!isStrictlyInside(projectStaging, workspaceReal)) {
          throw new AdminError(`Refusing project staging root outside workspace: ${projectStaging}`);
        }
        roots.projectStagingRoot = projectStaging;
      }
      const projectTrash = await ensureRealDirUnder(fsOps, projectBase, ".skill-trash", {
        mode: 493,
        forbidSymlink: true,
        create: createProject,
        allowParentSymlinkEscape: false
      });
      if (projectTrash !== null) {
        if (!isStrictlyInside(projectTrash, workspaceReal)) {
          throw new AdminError(`Refusing project trash root outside workspace: ${projectTrash}`);
        }
        roots.projectTrashRoot = projectTrash;
      }
    }
    const configHomeReal = await ensureRealDirUnder(fsOps, homeReal, ".config", {
      mode: 493,
      forbidSymlink: false,
      create: createUser,
      allowParentSymlinkEscape: true
    });
    if (configHomeReal !== null) {
      const userConfigReal = await ensureRealDirUnder(fsOps, configHomeReal, "opencode", {
        mode: 493,
        forbidSymlink: true,
        create: createUser,
        allowParentSymlinkEscape: true
      });
      if (userConfigReal !== null) {
        if (!isStrictlyInside(userConfigReal, homeReal)) {
          throw new AdminError(`Refusing user config root outside home directory: ${userConfigReal}`);
        }
        roots.userConfigRoot = userConfigReal;
        const userSkills = await ensureRealDirUnder(fsOps, userConfigReal, "skills", {
          mode: 493,
          forbidSymlink: true,
          create: createUser,
          allowParentSymlinkEscape: false
        });
        if (userSkills !== null) {
          if (!isStrictlyInside(userSkills, homeReal)) {
            throw new AdminError(`Refusing user skills root outside home directory: ${userSkills}`);
          }
          roots.userSkillsRoot = userSkills;
        }
        const userStaging = await ensureRealDirUnder(fsOps, userConfigReal, ".skill-staging", {
          mode: 493,
          forbidSymlink: true,
          create: createUser,
          allowParentSymlinkEscape: false
        });
        if (userStaging !== null) {
          if (!isStrictlyInside(userStaging, homeReal)) {
            throw new AdminError(`Refusing user staging root outside home directory: ${userStaging}`);
          }
          roots.userStagingRoot = userStaging;
        }
        const userTrash = await ensureRealDirUnder(fsOps, userConfigReal, ".skill-trash", {
          mode: 493,
          forbidSymlink: true,
          create: createUser,
          allowParentSymlinkEscape: false
        });
        if (userTrash !== null) {
          if (!isStrictlyInside(userTrash, homeReal)) {
            throw new AdminError(`Refusing user trash root outside home directory: ${userTrash}`);
          }
          roots.userTrashRoot = userTrash;
        }
      }
    }
    return roots;
  } catch (error) {
    throw new Error(toFriendlyError(error));
  }
}
var writeQueues = new Map;
function enqueueWrite(key, task) {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  const result = previous.then(task, task);
  const settled = result.then(() => {
    return;
  }, () => {
    return;
  });
  writeQueues.set(key, settled);
  settled.then(() => {
    if (writeQueues.get(key) === settled)
      writeQueues.delete(key);
  });
  return result;
}
async function scanSourceTree(fsOps, sourceReal) {
  const files = [];
  const pending = [{ dir: sourceReal, depth: 0 }];
  let entryCount = 0;
  let totalBytes = 0;
  while (pending.length > 0) {
    const current = pending.shift();
    const entries = await fsOps.readdir(current.dir);
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      entryCount += 1;
      if (entryCount > SKILL_IMPORT_LIMITS.maxEntries) {
        throw new AdminError(`Import source exceeds maximum entry count (${SKILL_IMPORT_LIMITS.maxEntries})`);
      }
      const abs = join(current.dir, entry.name);
      const rel = relative(sourceReal, abs);
      if (!isStrictlyInside(abs, sourceReal)) {
        throw new AdminError(`Refusing import source entry outside source directory: ${abs}`);
      }
      const info = await fsOps.lstat(abs);
      if (info.isSymbolicLink()) {
        throw new AdminError(`Import source contains a symbolic link: ${rel}`);
      }
      if (info.isDirectory()) {
        const depth = current.depth + 1;
        if (depth > SKILL_IMPORT_LIMITS.maxDepth) {
          throw new AdminError(`Import source exceeds maximum directory depth (${SKILL_IMPORT_LIMITS.maxDepth})`);
        }
        pending.push({ dir: abs, depth });
        continue;
      }
      if (!info.isFile()) {
        throw new AdminError(`Import source contains an unsupported entry type: ${rel}`);
      }
      if (files.length + 1 > SKILL_IMPORT_LIMITS.maxFiles) {
        throw new AdminError(`Import source exceeds maximum file count (${SKILL_IMPORT_LIMITS.maxFiles})`);
      }
      if (info.size > SKILL_IMPORT_LIMITS.maxFileBytes) {
        throw new AdminError(`Import source file exceeds maximum file size (${SKILL_IMPORT_LIMITS.maxFileBytes} bytes): ${rel}`);
      }
      totalBytes += info.size;
      if (totalBytes > SKILL_IMPORT_LIMITS.maxTotalBytes) {
        throw new AdminError(`Import source exceeds maximum total size (${SKILL_IMPORT_LIMITS.maxTotalBytes} bytes)`);
      }
      files.push({ rel, abs, size: info.size, dev: info.dev, ino: info.ino });
    }
  }
  if (!files.some((file) => file.rel === "SKILL.md")) {
    throw new AdminError("Import source must contain a SKILL.md file at its root");
  }
  return files;
}
function isOwnedStagingDir(guard) {
  const stagingDirAbs = resolve(guard.stagingDir);
  const stagingRootAbs = resolve(guard.stagingRootReal);
  if (!isSamePath2(dirname2(stagingDirAbs), stagingRootAbs))
    return false;
  const scopeRoot = guard.scope === "project" ? guard.roots.projectStagingRoot : guard.roots.userStagingRoot;
  if (!scopeRoot || !isSamePath2(stagingRootAbs, scopeRoot))
    return false;
  if (guard.scope === "project" && !isStrictlyInside(stagingRootAbs, guard.roots.workspaceReal))
    return false;
  if (guard.scope === "user" && !isStrictlyInside(stagingRootAbs, guard.roots.homeReal))
    return false;
  if (!STAGING_DIR_NAME_PATTERN.test(basename(stagingDirAbs)))
    return false;
  return true;
}
async function removeStagingSafely(fsOps, guard) {
  try {
    if (!isOwnedStagingDir(guard)) {
      return `staging cleanup refused: ownership check failed for ${guard.stagingDir}`;
    }
    const info = await lstatOrNull(fsOps, guard.stagingDir);
    if (!info)
      return null;
    if (info.isSymbolicLink()) {
      return `staging cleanup skipped: refusing symlink at ${guard.stagingDir}`;
    }
    await fsOps.rm(guard.stagingDir, { recursive: true, force: true });
    return null;
  } catch (error) {
    return `staging cleanup failed at ${guard.stagingDir}: ${toFriendlyError(error)}`;
  }
}
function formatTrashTimestamp(date) {
  const pad = (value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}
async function importSkillFromDirectory(opts) {
  try {
    const fsOps = getFs(opts.deps);
    if (opts.scope !== "project" && opts.scope !== "user") {
      return fail(`Invalid skill scope: ${String(opts.scope)}`);
    }
    if (typeof opts.sourceDir !== "string")
      return fail("Source directory must be a string");
    const rawSource = opts.sourceDir.trim();
    if (rawSource.length === 0)
      return fail("Source directory must not be empty");
    if (rawSource.length > 1024)
      return fail("Source directory path is too long (maximum 1024 characters)");
    if (/[\u0000-\u001f]/.test(rawSource))
      return fail("Source directory path contains control characters");
    const tildeExact = rawSource === "~";
    const tildeInside = rawSource.startsWith("~/");
    if (!tildeExact && !tildeInside && !isAbsolute(rawSource)) {
      return fail("Source directory must be an absolute path or start with ~/");
    }
    if (typeof opts.workspaceDirectory !== "string" || !isAbsolute(opts.workspaceDirectory)) {
      return fail("Workspace directory must be an absolute path");
    }
    let absoluteSource;
    if (tildeExact || tildeInside) {
      const homeReal = await resolveRealDirectory(fsOps, resolveHomeInput(opts.homeDir, opts.deps), "Home directory");
      absoluteSource = tildeExact ? homeReal : join(homeReal, rawSource.slice(2));
    } else {
      absoluteSource = rawSource;
    }
    let sourceReal;
    try {
      sourceReal = await fsOps.realpath(absoluteSource);
    } catch (error) {
      return fail(`Source directory could not be resolved: ${toFriendlyError(error)}`);
    }
    let sourceInfo;
    try {
      sourceInfo = await fsOps.stat(sourceReal);
    } catch (error) {
      return fail(`Source directory could not be inspected: ${toFriendlyError(error)}`);
    }
    if (!sourceInfo.isDirectory())
      return fail(`Source directory is not a directory: ${absoluteSource}`);
    const name = basename(sourceReal);
    const nameError = validateSkillDirName(name);
    if (nameError)
      return fail(nameError);
    const roots = await resolveSkillRoots({
      workspaceDirectory: opts.workspaceDirectory,
      homeDir: opts.homeDir ?? opts.deps?.homeDir,
      create: true,
      createScopes: [opts.scope],
      deps: opts.deps
    });
    const skillsRootReal = opts.scope === "project" ? roots.projectSkillsRoot : roots.userSkillsRoot;
    const stagingRootReal = opts.scope === "project" ? roots.projectStagingRoot : roots.userStagingRoot;
    if (!skillsRootReal || !stagingRootReal)
      return fail(INTERNAL_ROOT_ERROR);
    if (isSamePath2(stagingRootReal, skillsRootReal) || isStrictlyInside(stagingRootReal, skillsRootReal) || isStrictlyInside(skillsRootReal, stagingRootReal)) {
      return fail("Internal error: staging directory overlaps skills directory");
    }
    const destAbs = join(skillsRootReal, name);
    if (!isSamePath2(dirname2(destAbs), skillsRootReal)) {
      return fail("Internal error: skill destination is not a direct child of the skills root");
    }
    const queueKey = `${opts.scope}:${skillsRootReal}`;
    return await enqueueWrite(queueKey, async () => {
      let stagingCreated = false;
      let placed = false;
      let stagingGuard = null;
      try {
        const existing = await lstatOrNull(fsOps, destAbs);
        if (existing)
          throw new AdminError(`Skill already exists at ${destAbs}`);
        const manifest = await scanSourceTree(fsOps, sourceReal);
        const orderedFiles = [
          ...manifest.filter((file) => file.rel !== "SKILL.md"),
          ...manifest.filter((file) => file.rel === "SKILL.md")
        ];
        const stagingDir = join(stagingRootReal, randomBytes(8).toString("hex"));
        if (!isSamePath2(dirname2(stagingDir), stagingRootReal) || !isStrictlyInside(stagingDir, stagingRootReal)) {
          throw new AdminError(`Refusing staging directory outside staging root: ${stagingDir}`);
        }
        stagingGuard = { stagingDir, stagingRootReal, scope: opts.scope, roots };
        await fsOps.mkdir(stagingDir, { mode: 448, recursive: false });
        stagingCreated = true;
        let copiedBytes = 0;
        for (const file of orderedFiles) {
          const check = await fsOps.lstat(file.abs);
          if (check.isSymbolicLink()) {
            throw new AdminError(`Import source contains a symbolic link: ${file.rel}`);
          }
          if (!check.isFile()) {
            throw new AdminError(`Import source entry is no longer a regular file: ${file.rel}`);
          }
          if (check.dev !== file.dev || check.ino !== file.ino) {
            throw new AdminError(`Import source changed while copying: ${file.rel}`);
          }
          if (check.size > SKILL_IMPORT_LIMITS.maxFileBytes) {
            throw new AdminError(`Import source file exceeds maximum file size (${SKILL_IMPORT_LIMITS.maxFileBytes} bytes): ${file.rel}`);
          }
          copiedBytes += check.size;
          if (copiedBytes > SKILL_IMPORT_LIMITS.maxTotalBytes) {
            throw new AdminError(`Import source exceeds maximum total size (${SKILL_IMPORT_LIMITS.maxTotalBytes} bytes)`);
          }
          const destination = join(stagingDir, file.rel);
          if (!isStrictlyInside(destination, stagingDir)) {
            throw new AdminError(`Refusing staging destination outside staging directory: ${destination}`);
          }
          const destinationParent = dirname2(destination);
          if (!isSamePath2(destinationParent, stagingDir)) {
            await fsOps.mkdir(destinationParent, { mode: 448, recursive: true });
          }
          try {
            await fsOps.copyFile(file.abs, destination, constants.COPYFILE_EXCL);
          } catch (error) {
            if (errorCode(error) === "EEXIST") {
              throw new AdminError(`Refusing to overwrite existing file in staging (EEXIST): ${destination}`);
            }
            throw error;
          }
        }
        const existingAgain = await lstatOrNull(fsOps, destAbs);
        if (existingAgain)
          throw new AdminError(`Skill already exists at ${destAbs}`);
        try {
          await fsOps.rename(stagingDir, destAbs);
        } catch (error) {
          const code = errorCode(error);
          if (code === "EEXIST" || code === "ENOTEMPTY") {
            throw new AdminError(`Skill already exists at ${destAbs}`);
          }
          if (code === "EXDEV") {
            throw new AdminError(`Cannot move skill into place across filesystems (EXDEV): ${destAbs}`);
          }
          throw error;
        }
        placed = true;
        return {
          ok: true,
          name,
          targetDir: destAbs,
          skillMdPath: join(destAbs, "SKILL.md"),
          message: `Imported skill "${name}" into ${destAbs}`
        };
      } catch (error) {
        let message = toFriendlyError(error);
        if (stagingCreated && !placed && stagingGuard) {
          const cleanupNote = await removeStagingSafely(fsOps, stagingGuard);
          if (cleanupNote)
            message = `${message}; ${cleanupNote}`;
        }
        return fail(message);
      }
    });
  } catch (error) {
    return fail(toFriendlyError(error));
  }
}
async function trashLocalSkill(opts) {
  try {
    const fsOps = getFs(opts.deps);
    if (opts.scope !== "project" && opts.scope !== "user") {
      return fail(`Invalid skill scope: ${String(opts.scope)}`);
    }
    if (typeof opts.dirName !== "string")
      return fail("Skill directory name must be a string");
    const nameError = validateSkillDirName(opts.dirName);
    if (nameError)
      return fail(nameError);
    if (typeof opts.workspaceDirectory !== "string" || !isAbsolute(opts.workspaceDirectory)) {
      return fail("Workspace directory must be an absolute path");
    }
    const roots = await resolveSkillRoots({
      workspaceDirectory: opts.workspaceDirectory,
      homeDir: opts.homeDir ?? opts.deps?.homeDir,
      create: true,
      createScopes: [opts.scope],
      deps: opts.deps
    });
    const skillsRootReal = opts.scope === "project" ? roots.projectSkillsRoot : roots.userSkillsRoot;
    const trashRootReal = opts.scope === "project" ? roots.projectTrashRoot : roots.userTrashRoot;
    if (!skillsRootReal || !trashRootReal)
      return fail(INTERNAL_ROOT_ERROR);
    if (isSamePath2(trashRootReal, skillsRootReal) || isStrictlyInside(trashRootReal, skillsRootReal) || isStrictlyInside(skillsRootReal, trashRootReal)) {
      return fail("Internal error: trash directory overlaps skills directory");
    }
    if (opts.scope === "project" && !isStrictlyInside(trashRootReal, roots.workspaceReal)) {
      return fail("Internal error: trash directory is outside workspace");
    }
    if (opts.scope === "user" && !isStrictlyInside(trashRootReal, roots.homeReal)) {
      return fail("Internal error: trash directory is outside home directory");
    }
    const queueKey = `${opts.scope}:${skillsRootReal}`;
    return await enqueueWrite(queueKey, async () => {
      try {
        const target = join(skillsRootReal, opts.dirName);
        if (!isSamePath2(dirname2(target), skillsRootReal)) {
          throw new AdminError("Internal error: skill target is not a direct child of the skills root");
        }
        const entry = await lstatOrNull(fsOps, target);
        if (!entry)
          throw new AdminError(`Skill directory not found: ${target}`);
        if (entry.isSymbolicLink())
          throw new AdminError(`Refusing to trash a symbolic link: ${target}`);
        if (!entry.isDirectory())
          throw new AdminError(`Not a directory: ${target}`);
        const targetReal = await fsOps.realpath(target);
        const targetInfo = await fsOps.stat(targetReal);
        if (!targetInfo.isDirectory())
          throw new AdminError(`Not a directory: ${targetReal}`);
        if (!isSamePath2(dirname2(targetReal), skillsRootReal) || !isStrictlyInside(targetReal, skillsRootReal)) {
          throw new AdminError(`Refusing to trash directory outside skills root: ${targetReal}`);
        }
        const skillMdPath = join(targetReal, "SKILL.md");
        const mdInfo = await lstatOrNull(fsOps, skillMdPath);
        if (!mdInfo)
          throw new AdminError(`Skill directory is missing SKILL.md: ${targetReal}`);
        if (mdInfo.isSymbolicLink())
          throw new AdminError(`Refusing to trash skill whose SKILL.md is a symbolic link: ${skillMdPath}`);
        if (!mdInfo.isFile())
          throw new AdminError(`Refusing to trash skill whose SKILL.md is not a regular file: ${skillMdPath}`);
        const now = opts.deps?.now ? opts.deps.now() : new Date;
        const baseName = `${formatTrashTimestamp(now)}-${opts.dirName}`;
        let trashDest = null;
        for (let attempt = 0;attempt < MAX_TRASH_NAME_ATTEMPTS; attempt += 1) {
          const candidateName = attempt === 0 ? baseName : `${baseName}-${attempt}`;
          const candidate = join(trashRootReal, candidateName);
          if (!isSamePath2(dirname2(candidate), trashRootReal) || !isStrictlyInside(candidate, trashRootReal)) {
            throw new AdminError(`Refusing trash destination outside trash root: ${candidate}`);
          }
          const taken = await lstatOrNull(fsOps, candidate);
          if (!taken) {
            trashDest = candidate;
            break;
          }
        }
        if (!trashDest)
          throw new AdminError(`Could not allocate a trash directory name for ${opts.dirName}`);
        try {
          await fsOps.rename(targetReal, trashDest);
        } catch (error) {
          const code = errorCode(error);
          if (code === "EXDEV") {
            throw new AdminError(`Cannot move skill to trash across filesystems (EXDEV); source left in place: ${targetReal}`);
          }
          if (code === "EEXIST" || code === "ENOTEMPTY") {
            throw new AdminError(`Trash destination already exists: ${trashDest}`);
          }
          throw error;
        }
        return {
          ok: true,
          name: opts.dirName,
          targetDir: target,
          skillMdPath: join(target, "SKILL.md"),
          trashPath: trashDest,
          message: `Moved skill "${opts.dirName}" to trash at ${trashDest}. Move the folder back into ${skillsRootReal} to restore it.`
        };
      } catch (error) {
        return fail(toFriendlyError(error));
      }
    });
  } catch (error) {
    return fail(toFriendlyError(error));
  }
}

// src/tui.tsx
var EMPTY_LOADED_SKILLS = new Set;
var EMPTY_INVOKING_SKILLS = new Set;
var EMPTY_MCP_SERVERS = new Set;
var EMPTY_DISMISSED_IDS = new Set;
var DESCENDANT_HISTORY_PAGE_SIZE = 200;
var DESCENDANT_HISTORY_MAX_PAGES = 5;
var MAX_DESCENDANT_SESSIONS = 200;
var REFRESH_MIN_SPIN_MS = 400;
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
  const [separatorWidth, setSeparatorWidth] = createSignal5(0);
  const separator = () => {
    const label = " provided by plugin ";
    const dashes = Math.max(0, separatorWidth() - label.length);
    const right = Math.min(7, Math.floor(dashes / 2));
    return `${"-".repeat(dashes - right)}${label}${"-".repeat(right)}`;
  };
  let markdown;
  const scene = useRenderer();
  const syntaxStyle = createMemo4(() => createMarkdownSyntax(props.theme(), scene.nativeScene));
  createEffect5((previous) => {
    const style = syntaxStyle();
    if (markdown)
      updateMarkdownCode(markdown, style);
    previous?.destroy();
    return style;
  });
  onCleanup5(() => syntaxStyle().destroy());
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
  const path2 = props.skill.path;
  const source = path2 || "-";
  const chars = [...content].length.toLocaleString("en-US");
  const tok = (mode) => {
    const tokens = estimateSkillTokens(props.skill, mode);
    return tokens === undefined ? "-" : `~${formatTokenCount(tokens)} tok`;
  };
  return (() => {
    var _el$ = _$createElement6("box"), _el$2 = _$createElement6("scrollbox"), _el$3 = _$createElement6("text"), _el$4 = _$createElement6("text"), _el$5 = _$createElement6("text"), _el$6 = _$createElement6("box"), _el$7 = _$createElement6("text"), _el$8 = _$createElement6("markdown");
    _$insertNode5(_el$, _el$2);
    _$setProp6(_el$, "flexDirection", "column");
    _$setProp6(_el$, "paddingBottom", 1);
    _$setProp6(_el$, "paddingLeft", 2);
    _$setProp6(_el$, "paddingRight", 2);
    _$setProp6(_el$, "width", "100%");
    _$insertNode5(_el$2, _el$3);
    _$insertNode5(_el$2, _el$4);
    _$insertNode5(_el$2, _el$5);
    _$insertNode5(_el$2, _el$6);
    _$insertNode5(_el$2, _el$8);
    _$use2((scrollbox) => {
      scrollbox.verticalScrollBar.resetVisibilityControl();
      scrollbox.horizontalScrollBar.resetVisibilityControl();
    }, _el$2);
    _$setProp6(_el$2, "width", "100%");
    _$setProp6(_el$2, "flexGrow", 1);
    _$setProp6(_el$2, "minHeight", 0);
    _$setProp6(_el$2, "paddingRight", 1);
    _$setProp6(_el$2, "scrollX", false);
    _$setProp6(_el$3, "width", "100%");
    _$setProp6(_el$3, "flexShrink", 0);
    _$setProp6(_el$3, "wrapMode", "char");
    _$insert6(_el$3, () => `id: ${props.skill.id}`);
    _$setProp6(_el$4, "width", "100%");
    _$setProp6(_el$4, "flexShrink", 0);
    _$setProp6(_el$4, "wrapMode", "char");
    _$insert6(_el$4, () => `stats: chars ${chars} \xB7 list entry ${tok("listing")} \xB7 load cost ${tok("load-delta")} \xB7 total cost ${tok("loaded-total")}`);
    _$setProp6(_el$5, "width", "100%");
    _$setProp6(_el$5, "flexShrink", 0);
    _$setProp6(_el$5, "wrapMode", "char");
    _$insert6(_el$5, `path: ${source}`);
    _$insertNode5(_el$6, _el$7);
    _$setProp6(_el$6, "id", "skills-preview.separator");
    _$setProp6(_el$6, "width", "100%");
    _$setProp6(_el$6, "flexShrink", 0);
    _$setProp6(_el$6, "marginBottom", 1);
    _$setProp6(_el$6, "onSizeChange", function() {
      setSeparatorWidth(this.width);
    });
    _$setProp6(_el$7, "width", "100%");
    _$setProp6(_el$7, "flexShrink", 0);
    _$setProp6(_el$7, "wrapMode", "char");
    _$use2((renderable) => {
      markdown = renderable;
      updateMarkdownCode(renderable, syntaxStyle());
    }, _el$8);
    _$setProp6(_el$8, "width", "100%");
    _$setProp6(_el$8, "content", content);
    _$setProp6(_el$8, "tableOptions", {
      wrapMode: "char"
    });
    _$setProp6(_el$8, "onMouseUp", onPreviewMouseUp);
    _$effect6((_p$) => {
      var _v$ = Math.max(1, dims().height - 4), _v$2 = background(), _v$3 = props.theme().text.muted, _v$4 = background(), _v$5 = TextAttributes2.ITALIC, _v$6 = props.theme().text.muted, _v$7 = background(), _v$8 = TextAttributes2.ITALIC, _v$9 = props.theme().text.muted, _v$0 = background(), _v$1 = TextAttributes2.ITALIC, _v$10 = separator(), _v$11 = props.theme().text.muted, _v$12 = background(), _v$13 = TextAttributes2.ITALIC, _v$14 = syntaxStyle(), _v$15 = props.theme().markdown.text, _v$16 = background();
      _v$ !== _p$.e && (_p$.e = _$setProp6(_el$, "height", _v$, _p$.e));
      _v$2 !== _p$.t && (_p$.t = _$setProp6(_el$, "backgroundColor", _v$2, _p$.t));
      _v$3 !== _p$.a && (_p$.a = _$setProp6(_el$3, "fg", _v$3, _p$.a));
      _v$4 !== _p$.o && (_p$.o = _$setProp6(_el$3, "bg", _v$4, _p$.o));
      _v$5 !== _p$.i && (_p$.i = _$setProp6(_el$3, "attributes", _v$5, _p$.i));
      _v$6 !== _p$.n && (_p$.n = _$setProp6(_el$4, "fg", _v$6, _p$.n));
      _v$7 !== _p$.s && (_p$.s = _$setProp6(_el$4, "bg", _v$7, _p$.s));
      _v$8 !== _p$.h && (_p$.h = _$setProp6(_el$4, "attributes", _v$8, _p$.h));
      _v$9 !== _p$.r && (_p$.r = _$setProp6(_el$5, "fg", _v$9, _p$.r));
      _v$0 !== _p$.d && (_p$.d = _$setProp6(_el$5, "bg", _v$0, _p$.d));
      _v$1 !== _p$.l && (_p$.l = _$setProp6(_el$5, "attributes", _v$1, _p$.l));
      _v$10 !== _p$.u && (_p$.u = _$setProp6(_el$7, "content", _v$10, _p$.u));
      _v$11 !== _p$.c && (_p$.c = _$setProp6(_el$7, "fg", _v$11, _p$.c));
      _v$12 !== _p$.w && (_p$.w = _$setProp6(_el$7, "bg", _v$12, _p$.w));
      _v$13 !== _p$.m && (_p$.m = _$setProp6(_el$7, "attributes", _v$13, _p$.m));
      _v$14 !== _p$.f && (_p$.f = _$setProp6(_el$8, "syntaxStyle", _v$14, _p$.f));
      _v$15 !== _p$.y && (_p$.y = _$setProp6(_el$8, "fg", _v$15, _p$.y));
      _v$16 !== _p$.g && (_p$.g = _$setProp6(_el$8, "bg", _v$16, _p$.g));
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
    let disposed = false;
    const pendingAdminTimers = new Set;
    const pendingAdminResolvers = new Map;
    const [ui, mutateUI] = ctx.storage.memory("prefs", {
      initial: {
        collapsed: false,
        activeTab: "mcp",
        switch: "on",
        scope: "model",
        visibleSkills: 10,
        preview: "left-click",
        mention: "right-click",
        token: "listing",
        state: "on",
        filters: {
          ...DEFAULT_MANAGER_FILTERS
        }
      }
    });
    const [settingsStore, mutateSettings] = ctx.storage.store("settings", {
      initial: defaultStoredSettings()
    });
    const settings = () => migrateStoredSettings(settingsStore);
    const effectiveTab = () => settings().switch === "off" ? "mcp" : ui.activeTab ?? "mcp";
    const changeSettings = (update) => {
      mutateSettings((draft) => {
        const migrated = migrateStoredSettings(draft);
        const next = {
          ...migrated,
          ...update
        };
        if (next.preview !== "off" && next.preview === next.mention)
          throw new Error("Mouse button conflict");
        Object.assign(draft, migrated, next);
        draft.settingsVersion = CURRENT_SETTINGS_VERSION;
      }).catch((error) => {
        if (disposed)
          return;
        ctx.ui.toast.show({
          variant: "error",
          title: "MCP & Skills Sidebar",
          message: `Failed to save skills sidebar settings: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000
        });
      });
      if (update.switch === "off") {
        mutateUI((draft) => {
          draft.activeTab = "mcp";
        });
      }
    };
    const disposePrefsScope = createRoot((dispose) => {
      let migrating = false;
      createEffect5(() => {
        const version = settingsStore.settingsVersion;
        if (disposed || migrating || version === CURRENT_SETTINGS_VERSION)
          return;
        migrating = true;
        mutateSettings((draft) => {
          const migrated = migrateStoredSettings(draft);
          Object.assign(draft, migrated);
          draft.settingsVersion = CURRENT_SETTINGS_VERSION;
        }).catch((error) => {
          if (disposed)
            return;
          ctx.ui.toast.show({
            variant: "error",
            title: "MCP & Skills Sidebar",
            message: `Failed to migrate skills sidebar settings: ${error instanceof Error ? error.message : String(error)}`,
            duration: 5000
          });
        }).finally(() => {
          migrating = false;
        });
      });
      createEffect5(() => {
        if (settings().switch === "off" && ui.activeTab !== "mcp") {
          mutateUI((draft) => {
            draft.activeTab = "mcp";
          });
        }
      });
      return dispose;
    });
    const [loadedBySession, setLoadedBySession] = createSignal5(new Map);
    const [invokingBySession, setInvokingBySession] = createSignal5(new Map);
    const [invokingMcpBySession, setInvokingMcpBySession] = createSignal5(new Map);
    const [usedMcpBySession, setUsedMcpBySession] = createSignal5(new Map);
    const [dismissedSkillsBySession, setDismissedSkillsBySession] = createSignal5(new Map);
    const [dismissedMcpBySession, setDismissedMcpBySession] = createSignal5(new Map);
    const mcpUsedCountsBySession = new Map;
    const retryingMcpBySession = new Map;
    const knownParentBySession = new Map;
    const descendantHistoryBySession = new Map;
    const descendantHistoryPending = new Map;
    const descendantSyncRequested = new Set;
    const descendantHistoryRequested = new Set;
    const [descendantRevision, setDescendantRevision] = createSignal5(0);
    const bumpDescendantRevision = () => {
      if (!disposed)
        setDescendantRevision((revision) => revision + 1);
    };
    const [fileSamples, setFileSamples] = createSignal5(new Map);
    const sampling = new Map;
    const backfilled = new Set;
    const backfilling = new Map;
    const [refreshByLocation, setRefreshByLocation] = createSignal5(new Map);
    const compactionBySession = new Map;
    const deletedSessions = new Set;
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
    const retryMcpServer = (server, sessionID) => {
      if (disposed || server.status.status !== "failed" && server.status.status !== "disabled")
        return;
      if (!sessionID) {
        ctx.ui.toast.show({
          variant: "warning",
          title: "MCP",
          message: `Cannot reconnect MCP server ${server.name}: no active session`,
          duration: 5000
        });
        return;
      }
      const location = ctx.data.session.get(sessionID)?.location ?? ctx.location ?? ctx.data.location.default();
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
    };
    const renderSkillPreview = (skill, location) => {
      let raw;
      if (skill.path) {
        try {
          raw = readFileSync(skill.path, "utf8").replace(/\r\n/g, `
`);
        } catch {}
      }
      const previewSkill = createMemo4(() => ({
        ...skill,
        fileSamples: fileSamples().get(sampleKey(skill, location))
      }));
      return _$createComponent5(SkillPreviewDialog, {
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
    const [refreshing, setRefreshing] = createSignal5(false);
    const waitAtLeast = (started) => new Promise((resolve2) => {
      const remaining = REFRESH_MIN_SPIN_MS - (Date.now() - started);
      if (remaining <= 0) {
        resolve2();
        return;
      }
      let timer;
      let settled = false;
      const finish = () => {
        if (settled)
          return;
        settled = true;
        pendingAdminTimers.delete(timer);
        pendingAdminResolvers.delete(timer);
        resolve2();
      };
      timer = setTimeout(finish, remaining);
      pendingAdminTimers.add(timer);
      pendingAdminResolvers.set(timer, finish);
    });
    const refreshAll = async () => {
      if (disposed || refreshing())
        return;
      setRefreshing(true);
      const started = Date.now();
      const route = ctx.ui.router.current();
      const sessionID = route.type === "session" ? route.sessionID : undefined;
      const current = sessionID ? ctx.data.session.get(sessionID) : undefined;
      const location = current?.location ?? ctx.location ?? ctx.data.location.default();
      const mcpServer = ctx.data.location.mcp?.server;
      ctx.data.location.skill.invalidate(location);
      clearFileSamples(location);
      mcpServer?.invalidate?.(location);
      const refreshMcp = async () => {
        await mcpServer?.sync?.(location);
        const servers = mcpServer?.list?.(location) ?? [];
        const failed = servers.filter((server) => server.status.status === "failed");
        const client = ctx.client;
        if (failed.length === 0 || typeof client?.mcp?.connect !== "function")
          return;
        const results = await Promise.allSettled(failed.map((server) => client.mcp.connect({
          server: server.name,
          location: {
            directory: location.directory
          }
        })));
        mcpServer?.invalidate?.(location);
        await mcpServer?.sync?.(location);
        const failures = [];
        for (const [index, result] of results.entries()) {
          if (result.status !== "rejected")
            continue;
          const reason = result.reason instanceof Error ? result.reason.message : String(result.reason);
          failures.push(`Failed to reconnect MCP server ${failed[index].name}: ${reason}`);
        }
        if (failures.length > 0)
          throw new Error(failures.join("; "));
      };
      try {
        const [mcpResult, skillResult] = await Promise.allSettled([refreshMcp(), refreshSkills(location)]);
        if (disposed)
          return;
        const failures = [];
        if (mcpResult.status === "rejected") {
          failures.push(mcpResult.reason instanceof Error ? mcpResult.reason.message : String(mcpResult.reason));
        }
        if (skillResult.status === "rejected") {
          failures.push(skillResult.reason instanceof Error ? skillResult.reason.message : String(skillResult.reason));
        } else if (skillResult.value === false) {
          failures.push("skill refresh failed");
        }
        await waitAtLeast(started);
        if (disposed)
          return;
        if (failures.length > 0) {
          ctx.ui.toast.show({
            variant: "error",
            title: "MCP & Skills",
            message: `Failed to refresh MCP and skills: ${failures.join("; ")}`,
            duration: 5000
          });
        }
      } catch (error) {
        await waitAtLeast(started);
        if (disposed)
          return;
        ctx.ui.toast.show({
          variant: "error",
          title: "MCP & Skills",
          message: `Failed to refresh MCP and skills: ${error instanceof Error ? error.message : String(error)}`,
          duration: 5000
        });
      } finally {
        if (!disposed)
          setRefreshing(false);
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
    const entryMatchesSkill = (entryPath, skillMdPath) => {
      if (!entryPath || !skillMdPath)
        return false;
      if (isSameCanonicalPath(entryPath, skillMdPath))
        return true;
      return basename2(entryPath) === "SKILL.md" && isSameCanonicalPath(dirname3(entryPath), dirname3(skillMdPath));
    };
    const effectivePermissions = (sessionID, location, current = sessionID ? ctx.data.session.get(sessionID) : undefined, agents = ctx.data.location.agent.list(location)) => {
      if (sessionID && !current)
        return [];
      const agent = current?.agent === undefined ? agents?.[0] : agents?.find((item) => item.id === current.agent);
      return [...agent?.permissions ?? [], ...current?.permissions ?? []];
    };
    const managerSkillItems = (sessionID, location) => {
      const registered = ctx.data.location.skill.list(location) ?? [];
      const roots = sourceRootsFor(location.directory, homedir4());
      const permissions = effectivePermissions(sessionID, location);
      return toSummaries(registered, permissions, undefined, "registered").map((skill) => {
        const source = classifySkillSource(skill.path, roots);
        const deletable = (source === "project" || source === "user") && isDirectChildOfScopeRoot(skill.path, source, roots);
        return {
          ...skill,
          source,
          deletable
        };
      });
    };
    const runSkillAdminWithRefresh = async (location, scope, mode, action) => {
      const affected = new Map;
      affected.set(locationKey(location), location);
      if (scope === "user") {
        const fallback = ctx.data.location.default();
        if (fallback && !affected.has(locationKey(fallback)))
          affected.set(locationKey(fallback), fallback);
      }
      const locations = [...affected.values()];
      const refreshLocations = async () => {
        for (const loc of locations) {
          ctx.data.location.skill.invalidate(loc);
          clearFileSamples(loc);
          await refreshSkills(loc);
        }
      };
      const entryPresent = (loc, skillMdPath) => {
        const entries = ctx.data.location.skill.list(loc) ?? [];
        return entries.some((entry) => entryMatchesSkill(entry.path, skillMdPath));
      };
      const reflected = (skillMdPath) => mode === "import" ? locations.some((loc) => entryPresent(loc, skillMdPath)) : locations.every((loc) => !entryPresent(loc, skillMdPath));
      let res;
      try {
        res = await action();
      } catch (error) {
        res = {
          ok: false,
          error: error instanceof Error ? error.message : String(error)
        };
      }
      if (!res.ok) {
        if (!disposed)
          ctx.ui.toast.show({
            variant: "error",
            title: "Skills",
            message: res.error,
            duration: 5000
          });
        return res;
      }
      const okRes = res;
      await refreshLocations();
      if (disposed)
        return {
          ...okRes
        };
      const isReflected = () => reflected(okRes.skillMdPath);
      const reportSuccess = () => {
        if (disposed)
          return;
        ctx.ui.toast.show({
          variant: "success",
          title: "Skills",
          message: okRes.message,
          duration: 5000
        });
      };
      if (isReflected()) {
        reportSuccess();
        return {
          ...okRes
        };
      }
      const recheck = () => new Promise((resolve2) => {
        let timer;
        let settled = false;
        const finish = (value) => {
          if (settled)
            return;
          settled = true;
          pendingAdminTimers.delete(timer);
          pendingAdminResolvers.delete(timer);
          resolve2(value);
        };
        timer = setTimeout(() => {
          if (disposed) {
            finish(false);
            return;
          }
          refreshLocations().then(() => {
            if (disposed) {
              finish(false);
              return;
            }
            finish(isReflected());
          }).catch(() => finish(false));
        }, 600);
        pendingAdminTimers.add(timer);
        pendingAdminResolvers.set(timer, () => finish(false));
      });
      const reflectedAfterRecheck = await recheck();
      if (disposed)
        return {
          ...okRes
        };
      if (reflectedAfterRecheck) {
        reportSuccess();
        return {
          ...okRes
        };
      }
      const message = `Files updated (${okRes.name}), but OpenCode's skill registry has not refreshed yet. Restart OpenCode TUI or refresh skills manually to update the list.`;
      ctx.ui.toast.show({
        variant: "warning",
        title: "Skills",
        message,
        duration: 7000
      });
      return {
        ...okRes,
        warning: true,
        message
      };
    };
    const trashSkillItem = (location, row) => {
      const label = row.name ?? row.id;
      if (!row.deletable || row.source !== "project" && row.source !== "user") {
        return Promise.resolve({
          ok: false,
          error: `Skill "${label}" is read-only and cannot be moved to trash`
        });
      }
      if (!row.path) {
        return Promise.resolve({
          ok: false,
          error: `Skill "${label}" has no local SKILL.md path`
        });
      }
      const roots = sourceRootsFor(location.directory, homedir4());
      if (!isDirectChildOfScopeRoot(row.path, row.source, roots)) {
        return Promise.resolve({
          ok: false,
          error: `Refusing to trash skill "${label}": not a direct child of the ${row.source} skills root`
        });
      }
      const scope = row.source;
      const dirName = basename2(dirname3(row.path));
      return runSkillAdminWithRefresh(location, scope, "trash", () => trashLocalSkill({
        workspaceDirectory: location.directory,
        scope,
        dirName,
        ...scope === "user" ? {
          homeDir: homedir4()
        } : {}
      }));
    };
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
      const permissions = effectivePermissions(sessionID, location, current, agents);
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
      const gate = new Promise((resolve2) => {
        releaseFrame = resolve2;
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
    const openNativeMcp = () => {
      ctx.renderer.clearSelection();
      ctx.ui.dialog.clear();
      ctx.keymap.dispatch("mcp.list");
    };
    const openManagerDialog = (initialPage) => {
      if (disposed)
        return;
      stopNativeSelection?.();
      ctx.renderer.clearSelection();
      const route = ctx.ui.router.current();
      const sessionID = route.type === "session" ? route.sessionID : undefined;
      const location = (sessionID ? ctx.data.session.get(sessionID)?.location : undefined) ?? ctx.location ?? ctx.data.location.default();
      ctx.ui.dialog.show(() => _$createComponent5(SkillsDialog, {
        ctx,
        initialPage,
        settings,
        onChange: changeSettings,
        servers: () => prioritizeMcpErrors(ctx.data.location.mcp?.server?.list(location) ?? []),
        filters: () => ui.filters ?? DEFAULT_MANAGER_FILTERS,
        onChangeFilters: (update) => mutateUI((draft) => {
          draft.filters = {
            ...draft.filters ?? DEFAULT_MANAGER_FILTERS,
            ...update
          };
        }),
        onServerRetry: (server) => retryMcpServer(server, sessionID),
        onOpenNativeMcp: openNativeMcp,
        skillItems: () => managerSkillItems(sessionID, location),
        location: () => location,
        onImportSkill: (sourceDir, scope) => runSkillAdminWithRefresh(location, scope, "import", () => importSkillFromDirectory({
          workspaceDirectory: location.directory,
          sourceDir,
          scope,
          ...scope === "user" ? {
            homeDir: homedir4()
          } : {}
        })),
        onTrashSkill: (row) => trashSkillItem(location, row)
      }));
      ctx.ui.dialog.set({
        size: "large",
        centered: true
      });
    };
    ctx.keymap.layer(() => ({
      mode: "global",
      commands: [{
        id: "opencode-skills-mcp-tui.sider",
        title: "MCP & Skills Sidebar",
        description: "Configure the MCP & Skills sidebar",
        group: "Skills",
        palette: true,
        slash: {
          name: "skills-sidebar"
        },
        run: () => openManagerDialog("settings")
      }, {
        id: "opencode-skills-mcp-tui.tab.mcp",
        title: "Show MCP sidebar tab",
        palette: true,
        group: "Skills",
        run: () => mutateUI((draft) => {
          draft.activeTab = "mcp";
          draft.collapsed = false;
        })
      }, {
        id: "opencode-skills-mcp-tui.tab.skill",
        title: "Show SKILL sidebar tab",
        palette: true,
        group: "Skills",
        enabled: () => settings().switch === "on",
        run: () => mutateUI((draft) => {
          draft.activeTab = "skill";
          draft.collapsed = false;
        })
      }, {
        id: "opencode-skills-mcp-tui.toggle",
        title: "Toggle MCP & Skills sidebar",
        palette: true,
        group: "Skills",
        run: toggleCollapsed
      }, {
        id: "opencode-skills-mcp-tui.manage",
        title: "Open MCP & Skills manager",
        palette: true,
        group: "Skills",
        run: () => openManagerDialog(effectiveTab())
      }]
    }));
    const unregisterSlot = ctx.ui.slot({
      prepend: "sidebar.content",
      render: (input) => {
        const session = createMemo4(() => ctx.data.session.get(input.sessionID));
        createEffect5(() => {
          const location = session()?.location;
          if (!location || disposed)
            return;
          refreshSkills({
            directory: location.directory,
            workspaceID: location.workspaceID
          });
        });
        const panel = createMemo4(() => skillsView(input.sessionID, settings().scope, loadedBySession().get(input.sessionID) ?? EMPTY_LOADED_SKILLS));
        const mcpServers = createMemo4(() => prioritizeMcpErrors(ctx.data.location.mcp?.server?.list(session()?.location) ?? []));
        const slotLocation = () => session()?.location ?? ctx.location ?? ctx.data.location.default();
        createEffect5(() => {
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
        return _$createComponent5(SkillsMcpBar, {
          collapsed: () => ui.collapsed,
          activeTab: effectiveTab,
          switchOn: () => settings().switch === "on",
          onToggleCollapsed: toggleCollapsed,
          onSelectTab: (tab) => mutateUI((draft) => {
            draft.activeTab = tab;
            draft.collapsed = false;
          }),
          onOpenManage: () => openManagerDialog(effectiveTab()),
          refreshing: () => refreshing(),
          onRefresh: () => {
            refreshAll();
          },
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
          onServerRetry: (server) => retryMcpServer(server, input.sessionID),
          skills: () => panel().skills,
          skillScope: () => settings().scope,
          loadedIDs: () => loadedBySession().get(input.sessionID) ?? EMPTY_LOADED_SKILLS,
          invokingIDs: () => invokingBySession().get(input.sessionID) ?? EMPTY_INVOKING_SKILLS,
          dismissedIDs: () => dismissedSkillsBySession().get(input.sessionID) ?? EMPTY_DISMISSED_IDS,
          emptyMessage: () => panel().emptyMessage,
          locationDirectory: () => slotLocation().directory,
          visibleSkills: () => settings().visibleSkills,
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
          },
          theme: () => ctx.theme,
          themeMode: () => ctx.themeMode
        });
      }
    });
    return () => {
      disposed = true;
      disposePrefsScope();
      stopNativeSelection?.();
      if (initialRefreshTimer !== undefined)
        clearTimeout(initialRefreshTimer);
      for (const timer of [...pendingAdminTimers]) {
        clearTimeout(timer);
        pendingAdminResolvers.get(timer)?.();
      }
      pendingAdminTimers.clear();
      pendingAdminResolvers.clear();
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
