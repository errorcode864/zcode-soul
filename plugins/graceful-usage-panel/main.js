// graceful-usage-panel v0.9.0（优雅会话用量指示）：基于原版 usage-panel-plus 重构布局与历史留存
// 1. 位置与对齐：挂在最新一条「工作中 / 已工作 / 已停止」节点正后方，左列固定 132px 并动态补偿
//    聊天区缩进，确保「已工作 / 已停止」历史行与「工作中」实时行左右垂直对齐、上下严格居中。
// 2. 历史快照持久留存：按稳定轮次键（耗时 + 去按钮纯文本摘要 + 重复序）将已完成回合统计存入
//    sessionStorage（按会话隔离，每会话保留最近 60 轮），并用 turnId 锁定防止跨轮早到 SSE 覆盖；
//    React 重建或切换会话后自动巡检原地恢复，点击历史快照可弹出该轮当时的数据详情。
// 3. 轮 / 步实时显示：当本地统计服务返回 turn 字段时，胶囊显示「xx 轮 xx 步 · xx tok/s」
//    （累计对话回合数 + 本回合模型请求步数，每轮重新计数），旧服务自动兼容回退为「xx 轮」。
// 配色用宿主 --color-* 变量，深浅色随应用主题自动跟随；原生「上下文容量」弹层不改动。
(function () {
    "use strict";
    var VERSION = "0.9.0";
    var ID = "graceful-usage-panel";
    var DONE_HEADER_RE = /^(?:已工作|已停止|已中断|已取消|出错)/;
    var host = window.__zcodeSoul = window.__zcodeSoul || { registry: {} };
    var util = window.__zcodeSoul.shared;

    if (host.registry[ID]) {
        if (host.registry[ID].version === VERSION) {
            if (host.registry[ID].remount) host.registry[ID].remount();
            return;
        }
        try {
            if (host.registry[ID].teardown) host.registry[ID].teardown();
        } catch (err) {}
    }

    var PORT = window.__ZCODE_SOUL_STATS_PORT__ || 9340;
    var STATS_BASE = "http://127.0.0.1:" + PORT + "/stats";
    var ROOT_ID = "zcode-soul-graceful-usage-row";
    var PANEL_ID = "zcode-soul-graceful-usage-panel";
    var PANEL_MARGIN = 12;
    var PANEL_GAP = 8;
    var COL_WIDTH = 132;

    var ROW_SEL = ":is(#" + ROOT_ID + ",[data-zcode-soul-graceful-usage-snapshot='1'])";
    var style = document.createElement("style");
    style.setAttribute("data-zcode-soul-graceful-usage-style", "1");
    style.textContent = [
        "[data-zcode-soul-graceful-usage-host='done'],[data-zcode-soul-graceful-usage-snap-host='1']{",
        "justify-content:flex-start!important;column-gap:0!important;row-gap:4px!important;align-items:center!important}",
        "[data-zcode-soul-graceful-usage-host='live']{display:flex!important;align-items:center!important;flex-wrap:wrap!important;",
        "justify-content:flex-start!important;column-gap:0!important;row-gap:4px!important}",
        "[data-zcode-soul-graceful-usage-col='done'],[data-zcode-soul-graceful-usage-snap-col='1']{",
        "flex:0 0 " + COL_WIDTH + "px!important;width:" + COL_WIDTH + "px!important;min-width:" + COL_WIDTH + "px!important;",
        "box-sizing:border-box!important;white-space:nowrap!important}",
        "[data-zcode-soul-graceful-usage-col='live']{",
        "flex:0 0 calc(" + COL_WIDTH + "px + var(--zcode-soul-live-offset,0px))!important;",
        "width:calc(" + COL_WIDTH + "px + var(--zcode-soul-live-offset,0px))!important;",
        "min-width:calc(" + COL_WIDTH + "px + var(--zcode-soul-live-offset,0px))!important;",
        "box-sizing:border-box!important;white-space:nowrap!important}",
        ROW_SEL + "{display:inline-flex;align-items:center;align-self:center;justify-content:flex-start;gap:10px;",
        "min-width:0;max-width:100%;margin:0;padding:0;background:transparent;font-size:13px;line-height:20px}",
        ROW_SEL + " .pill{display:inline-flex;align-items:center;gap:6px;box-sizing:border-box;height:21px;",
        "max-width:100%;padding:0 8px;border:none;border-radius:24px;background:transparent;",
        "color:var(--color-foreground-subtle,#9aa0a8);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;cursor:pointer}",
        ROW_SEL + " .pill svg{width:14px;height:14px;flex:none}",
        ROW_SEL + " .pill:hover," + ROW_SEL + " .pill[aria-expanded='true']{",
        "background:var(--color-hover,rgba(255,255,255,.07));color:var(--color-foreground,#c6cad1)}",
        ROW_SEL + " .label{min-width:0;overflow:hidden;text-overflow:ellipsis}",
        ROW_SEL + " .sep{color:var(--color-border,#3a3e46);margin:0 6px}",
        "#" + PANEL_ID + "{position:fixed;z-index:1100;box-sizing:border-box;display:none;",
        "width:max-content;min-width:min(300px,calc(100vw - 24px));max-width:min(440px,calc(100vw - 24px));",
        "padding:16px;border:0;border-radius:12px;background:var(--color-popover,#1f2126);",
        "box-shadow:0 8px 28px rgba(0,0,0,.5);font-size:12px;line-height:18px;color:var(--color-foreground,#c6cad1);cursor:default}",
        "#" + PANEL_ID + ".open{display:block}",
        "#" + PANEL_ID + " .title{display:flex;justify-content:space-between;gap:16px;margin-bottom:8px;",
        "color:var(--color-foreground,#e8eaed);font-weight:500}",
        "#" + PANEL_ID + " .title-rule{margin-bottom:10px;border-top:.5px solid var(--color-border,#33363c)}",
        "#" + PANEL_ID + " .title-value{font-variant-numeric:tabular-nums}",
        "#" + PANEL_ID + " .title-label{display:inline-flex;align-items:center;gap:6px;min-width:0}",
        "#" + PANEL_ID + " .title-label svg{width:14px;height:14px;flex:none}",
        "#" + PANEL_ID + " .details{display:grid;grid-template-columns:minmax(76px,auto) minmax(0,1fr);",
        "gap:6px 16px;margin:0;color:var(--color-foreground-subtle,#9aa0a8)}",
        "#" + PANEL_ID + " .details dt,#" + PANEL_ID + " .details dd{min-width:0;margin:0}",
        "#" + PANEL_ID + " .details dd{color:var(--color-foreground,#c6cad1);font-variant-numeric:tabular-nums;text-align:right}"
    ].join("");

    // deepseek harness 原版图标（dsh-client-ui-primitives，viewBox 0 0 16 16）
    var ICON_GAUGE = '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<path d="M3.49 13.26A6.375 6.375 0 1 1 12.51 13.26" stroke="currentColor" stroke-width="1.25"/>' +
        '<path d="M8 8.75L11.4 5.35" stroke="currentColor" stroke-width="1.25"/>' +
        '<circle cx="8" cy="8.75" r="1.55" fill="currentColor"/></svg>';
    var ICON_DATABASE = '<svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<ellipse cx="8" cy="3.6" rx="5.75" ry="2.4" stroke="currentColor" stroke-width="1.25"/>' +
        '<path d="M2.25 3.6V12.3A5.75 2.4 0 0 0 13.75 12.3V3.6" stroke="currentColor" stroke-width="1.25"/>' +
        '<path d="M2.25 7.95A5.75 2.4 0 0 0 13.75 7.95" stroke="currentColor" stroke-width="1.25"/></svg>';

    // 紧凑格式化：来自运行时共享工具（deepseek formatTokens 口径）
    var fmtTokens = util.fmtTokens;
    var fmtExact = util.fmtExact;

    // 统计接口地址：pathSuffix 为 ""（快照）或 "/stream"（推送），携带当前会话 ID
    function statsUrl(pathSuffix) {
        var base = STATS_BASE + (pathSuffix || "");
        var sid = util.currentSessionId();
        return sid ? base + "?session=" + encodeURIComponent(sid) : base;
    }

    // 数据帧归属校验：非当前会话的数据一律丢弃，防止并发会话串台（运行时共享工具，
    // 服务端无 sessionId 字段时退回从 sessionFile 文件名判断）

    // 清理历史实例残留的同 id 节点。走到这里说明页面上已无同版本存活实例（首次注入、
    // 卸载或旧版 teardown 之后），现存行/弹层/样式——含旧实例 teardown 后被其已排队
    // rAF 回调重新挂出的僵尸节点——均已无主，一并移除，避免双份叠加
    var staleNodes = document.querySelectorAll(
        "#" + ROOT_ID + ",#" + PANEL_ID + ",style[data-zcode-soul-graceful-usage-style]");
    for (var si = 0; si < staleNodes.length; si++) staleNodes[si].remove();

    var root = document.createElement("div");
    root.id = ROOT_ID;

    var timePill = document.createElement("button");
    timePill.type = "button";
    timePill.className = "pill";
    timePill.setAttribute("aria-haspopup", "dialog");
    timePill.innerHTML = ICON_GAUGE + '<span class="label"></span>';

    var usagePill = document.createElement("button");
    usagePill.type = "button";
    usagePill.className = "pill";
    usagePill.setAttribute("aria-haspopup", "dialog");
    usagePill.innerHTML = ICON_DATABASE + '<span class="label"></span>';

    root.appendChild(timePill);
    root.appendChild(usagePill);

    var panel = document.createElement("div");
    panel.id = PANEL_ID;
    panel.setAttribute("role", "dialog");

    var stats = null;
    var openPill = null; // 'time' | 'usage' | null
    var openAnchor = null; // 当前打开弹窗对应的 pill 节点
    var openSnapStats = null; // 若点击历史快照，弹窗展示该快照对应轮次的数据
    var stream = null; // SSE 连接
    var fallbackTimer = null; // SSE 不可用时的低频轮询
    var disposed = false; // teardown 置位：作废已排队的延迟回调，防止旧实例卸载后把自己重新挂回页面
    var snapshotStore = Object.create(null); // turnKey -> { timeParts, usageParts, stats }
    var lastGoodSnap = null; // 最近一次有效渲染快照（即使 root 被 React 拔掉也能落表保存）
    var lastCardKey = null; // 当前 card 对应的稳定轮次键
    var lastReconcileAt = 0;

    function sepSpan() {
        var s = document.createElement("span");
        s.className = "sep";
        s.setAttribute("aria-hidden", "true");
        s.textContent = "·";
        return s;
    }
    function setLabel(pill, parts) {
        var label = pill.querySelector(".label");
        label.textContent = parts[0];
        for (var i = 1; i < parts.length; i++) {
            label.appendChild(sepSpan());
            label.appendChild(document.createTextNode(parts[i]));
        }
    }

    function cacheHitText(t) {
        if (t.cacheHitRate == null) return null;
        if (t.inputTokens + t.cacheReadTokens <= 0) return null;
        return Math.round(t.cacheHitRate) + "%";
    }

    function renderPills() {
        var s = stats || {};
        var t = s.totals || {};
        var tps = s.speed && s.speed.avg ? Math.round(s.speed.avg) + " tok/s" : null;
        var turnInfo = s.turn || null;
        var turnPart = (turnInfo && turnInfo.turns > 0)
            ? (turnInfo.turns + " 轮 " + (turnInfo.steps > 0 ? turnInfo.steps : 1) + " 步")
            : ((t.requests || 0) + " 轮");
        var timeParts = [turnPart];
        if (tps) timeParts.push(tps);
        setLabel(timePill, timeParts);

        var hit = cacheHitText(t);
        var usageParts = [fmtTokens(t.totalTokens) + " tok"];
        if (hit !== null) usageParts.push("缓存命中 " + hit);
        setLabel(usagePill, usageParts);

        timePill.setAttribute("aria-label", timeParts.join(" · "));
        usagePill.setAttribute("aria-label", usageParts.join(" · "));

        if (stats && ((t.requests || 0) > 0 || (t.totalTokens || 0) > 0)) {
            lastGoodSnap = {
                turnId: turnInfo && turnInfo.turnId ? turnInfo.turnId : null,
                timeParts: timeParts.slice(),
                usageParts: usageParts.slice(),
                stats: stats
            };
            // 同步校准已存历史快照中匹配 turnId 的「xx 轮 xx 步」文案
            if (turnInfo && Array.isArray(turnInfo.recent) && turnInfo.recent.length) {
                var recentMap = Object.create(null);
                for (var ri = 0; ri < turnInfo.recent.length; ri++) {
                    var item = turnInfo.recent[ri];
                    if (item && item.turnId) recentMap[item.turnId] = item;
                }
                var storeDirty = false;
                var storeKeys = Object.keys(snapshotStore);
                for (var sk = 0; sk < storeKeys.length; sk++) {
                    var entry = snapshotStore[storeKeys[sk]];
                    if (!entry || !entry.turnId) continue;
                    var matched = recentMap[entry.turnId];
                    if (!matched) continue;
                    var expectedPart = matched.turns + " 轮 " + (matched.steps || 1) + " 步";
                    if (!entry.timeParts || entry.timeParts[0] !== expectedPart) {
                        entry.timeParts = [expectedPart].concat((entry.timeParts || []).slice(1));
                        storeDirty = true;
                    }
                }
                if (storeDirty) persistSnapshotStore();
            }
            if (card && card.tagName === "BUTTON" && card.isConnected) {
                var liveKey = getTurnKey(card, getDoneButtons());
                if (liveKey) {
                    lastCardKey = liveKey;
                    saveTurnSnapshot(liveKey, lastGoodSnap);
                }
            }
        }
    }

    function renderPanel() {
        var s = openSnapStats || stats || {};
        var t = s.totals || {};
        var hit = cacheHitText(t);
        if (openPill === "time") {
            panel.innerHTML =
                '<div class="title"><span class="title-label">' + ICON_GAUGE + "会话统计</span></div>" +
                '<div class="title-rule" aria-hidden="true"></div>' +
                '<dl class="details">' +
                "<dt>模型用时</dt><dd>" + (s.time ? s.time.modelText : "—") + "</dd>" +
                "<dt>工具调用用时</dt><dd>" + (s.time ? s.time.toolText : "—") + "</dd>" +
                "<dt>请求次数</dt><dd>" + (t.requests || 0) + "</dd>" +
                (s.speed && s.speed.avg
                    ? "<dt>输出速度（TPS）</dt><dd>" + Math.round(s.speed.avg) + " tok/s</dd>"
                    : "") +
                "</dl>";
        } else {
            panel.innerHTML =
                '<div class="title"><span class="title-label">' + ICON_DATABASE + "Token 用量</span>" +
                '<span class="title-value">' + fmtExact(t.totalTokens) + " tok</span></div>" +
                '<div class="title-rule" aria-hidden="true"></div>' +
                '<dl class="details">' +
                (hit !== null ? "<dt>缓存命中</dt><dd>" + hit + "</dd>" : "") +
                "<dt>未缓存输入</dt><dd>" + fmtExact(t.inputTokens) + " tok</dd>" +
                "<dt>缓存读取</dt><dd>" + fmtExact(t.cacheReadTokens) + " tok</dd>" +
                "<dt>输出</dt><dd>" + fmtExact(t.outputTokens) + " tok</dd>" +
                "</dl>";
        }
    }

    // 面板锚在 pill 上方，视口内 clamp（deepseek useAnchoredPosition 同款约束）
    function placePanel() {
        var pill = openAnchor && openAnchor.isConnected ? openAnchor : (openPill === "time" ? timePill : usagePill);
        if (!pill) return;
        panel.style.left = "0px";
        panel.style.top = "0px";
        var r = pill.getBoundingClientRect();
        var w = panel.offsetWidth;
        var h = panel.offsetHeight;
        var left = Math.min(Math.max(PANEL_MARGIN, r.left + r.width / 2 - w / 2), window.innerWidth - w - PANEL_MARGIN);
        var top = r.top - h - PANEL_GAP;
        if (top < PANEL_MARGIN) top = Math.min(r.bottom + PANEL_GAP, window.innerHeight - h - PANEL_MARGIN);
        panel.style.left = Math.round(left) + "px";
        panel.style.top = Math.round(top) + "px";
    }

    function closePanel() {
        openPill = null;
        openAnchor = null;
        openSnapStats = null;
        panel.classList.remove("open");
        timePill.setAttribute("aria-expanded", "false");
        usagePill.setAttribute("aria-expanded", "false");
        var expanded = document.querySelectorAll("[data-zcode-soul-graceful-usage-snapshot='1'] .pill[aria-expanded='true']");
        for (var i = 0; i < expanded.length; i++) expanded[i].setAttribute("aria-expanded", "false");
    }

    function openPanel(which, anchorPill, snapStats) {
        openPill = which;
        openAnchor = anchorPill || (which === "time" ? timePill : usagePill);
        openSnapStats = snapStats || null;
        renderPanel();
        panel.classList.add("open");
        placePanel();
        timePill.setAttribute("aria-expanded", !snapStats && which === "time" ? "true" : "false");
        usagePill.setAttribute("aria-expanded", !snapStats && which === "usage" ? "true" : "false");
        if (anchorPill && snapStats) {
            var expanded = document.querySelectorAll("[data-zcode-soul-graceful-usage-snapshot='1'] .pill[aria-expanded='true']");
            for (var i = 0; i < expanded.length; i++) expanded[i].setAttribute("aria-expanded", "false");
            anchorPill.setAttribute("aria-expanded", "true");
        }
    }

    timePill.addEventListener("click", function () {
        openPill === "time" && openAnchor === timePill ? closePanel() : openPanel("time", timePill, null);
    });
    usagePill.addEventListener("click", function () {
        openPill === "usage" && openAnchor === usagePill ? closePanel() : openPanel("usage", usagePill, null);
    });

    function onDocPointerDown(e) {
        if (!openPill) return;
        if (root.contains(e.target) || panel.contains(e.target)) return;
        if (e.target && e.target.closest && e.target.closest("[data-zcode-soul-graceful-usage-snapshot='1']")) return;
        closePanel();
    }
    function onDocKeyDown(e) {
        if (e.key === "Escape" && openPill) closePanel();
    }
    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("keydown", onDocKeyDown);

    function applyStats(s) {
        if (!s || !s.ok) return;
        // 丢弃其他会话的数据帧（SSE 连接建立早于会话切换时可能出现）
        if (!util.isForCurrentSession(s)) return;
        stats = s;
        renderPills();
        if (openPill) {
            renderPanel();
            placePanel();
        }
    }

    function refresh() {
        fetch(statsUrl())
            .then(function (res) { return res.json(); })
            .then(applyStats)
            .catch(function () { /* 服务未就绪时保持占位 */ });
    }

    function startFallbackPolling() {
        if (fallbackTimer) return;
        fallbackTimer = setInterval(refresh, 5000);
    }

    function closeStatsStream() {
        if (stream) {
            try { stream.close(); } catch (err) {}
            stream = null;
        }
    }

    // 数据通道：SSE 推送，服务端在会话记录变化时主动下发；连接即收到当前快照。
    // 连接 URL 携带会话 ID，服务端只为该会话推送数据
    function startStatsStream() {
        if (typeof EventSource === "undefined") {
            startFallbackPolling();
            return;
        }
        try {
            stream = new EventSource(statsUrl("/stream"));
        } catch (err) {
            startFallbackPolling();
            return;
        }
        stream.onmessage = function (event) {
            try { applyStats(JSON.parse(event.data)); } catch (err) { /* 忽略坏帧 */ }
        };
        stream.onerror = function () {
            // 断开时 EventSource 会自动重连；彻底关闭（服务无此路由）时退回轮询
            if (stream && stream.readyState === 2) startFallbackPolling();
        };
    }

    // 定位最新一条「工作中 / 已工作 / 已停止」节点，把用量指示挂在它正后方
    function locateWorkHeader() {
        var candidates = getDoneButtons();
        var workingSpans = document.querySelectorAll("span.animated-gradient-text");
        for (var j = 0; j < workingSpans.length; j++) {
            if (/^工作中/.test((workingSpans[j].textContent || "").trim()) && workingSpans[j].parentElement) {
                candidates.push(workingSpans[j].parentElement);
            }
        }
        if (!candidates.length) return null;
        var last = candidates[candidates.length - 1];
        return last && last.parentElement ? { btn: last, parent: last.parentElement } : null;
    }

    // 新会话首页（还没有任何消息）不显示统计——deepseek 同款行为：
    // 此时 /stats 只有上一个会话的数据，显示出来是误导。
    // 首选结构信号：草稿态 SessionPane 把 data-session-id 标为 "draft"（上游
    // SessionPane.tsx 的 sessionId ?? "draft"，全仓唯一渲染点），不依赖任何异步内容；
    // 输入框是 Lexical contenteditable，页面无 textarea，文案判定只剩异步加载的
    // 快捷按钮在撑，首页挂载到按钮渲染之间会误判成会话页而闪出 0轮 0tok
    function isNewChatPage() {
        var pane = document.querySelector("[data-session-id]");
        var sid = pane ? pane.getAttribute("data-session-id") : null;
        if (sid) return sid === "draft";
        // 旧版客户端无该属性：退回文案/快捷按钮启发式
        var ta = document.querySelector("textarea");
        if (ta && /向 ZCode 提问|描述你想要/.test(ta.placeholder || "")) return true;
        var shortcuts = ["周报总结", "报错修复", "PPT 制作", "闲时任务"];
        var buttons = document.querySelectorAll("button");
        for (var i = 0; i < buttons.length; i++) {
            if (shortcuts.indexOf((buttons[i].textContent || "").trim()) !== -1) return true;
        }
        return false;
    }

    // 低频清扫（随可见性复核节流）：移除历史实例僵尸回调可能重新挂出的同 id 节点，
    // 本实例是页面唯一存活者，见到他者即无主
    function sweepStale() {
        var nodes = document.querySelectorAll("#" + ROOT_ID + ",#" + PANEL_ID);
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i] !== root && nodes[i] !== panel) nodes[i].remove();
        }
    }

    function updateVisibility() {
        lastVisibilityAt = Date.now();
        sweepStale();
        root.style.display = (!card && isNewChatPage()) ? "none" : "";
    }

    // 结构快照：快路径只读这几个缓存，全部命中时不发起任何查询与 DOM 操作
    var card = null;
    var liveHost = null;
    var liveCol = null;
    var lastVisibilityAt = 0;

    function getDoneButtons() {
        var list = [];
        var btns = document.querySelectorAll('button[class*="group/history-message"]');
        for (var i = 0; i < btns.length; i++) {
            if (DONE_HEADER_RE.test((btns[i].textContent || "").trim())) {
                list.push(btns[i]);
            }
        }
        return list;
    }

    // 提取元素内非按钮的纯文本，避免 hover 出现的「复制」「编辑」按钮干扰轮次键
    function cleanText(el) {
        if (!el) return "";
        var out = "";
        try {
            var walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            var node;
            while ((node = walker.nextNode())) {
                if (node.parentElement && node.parentElement.closest("button")) continue;
                out += node.nodeValue;
            }
        } catch (err) {
            out = el.textContent || "";
        }
        return out.replace(/\s+/g, " ").trim();
    }

    // 为每一条「已工作」行生成稳定轮次键（耗时 + 用户提问摘要 + 助手正文摘要 + 重复序）
    function getTurnKey(btn, doneList) {
        if (!btn) return null;
        var workText = (btn.textContent || "").replace(/\s+/g, " ").trim();
        var msg = btn.closest ? btn.closest(".history-message") : null;
        var userEl = msg ? msg.querySelector('[class*="group/user-row"]') : null;
        var asstEl = msg ? msg.querySelector('[class*="group/assistant-row"]') : null;
        var userText = cleanText(userEl).slice(0, 60);
        var asstText = cleanText(asstEl).slice(0, 80);
        var base = workText + "|" + userText + "|" + asstText;
        var dupIdx = 0;
        if (doneList && doneList.length) {
            for (var i = 0; i < doneList.length; i++) {
                if (doneList[i] === btn) break;
                var w = (doneList[i].textContent || "").replace(/\s+/g, " ").trim();
                if (w === workText) {
                    var m = doneList[i].closest ? doneList[i].closest(".history-message") : null;
                    var u = cleanText(m ? m.querySelector('[class*="group/user-row"]') : null).slice(0, 60);
                    var a = cleanText(m ? m.querySelector('[class*="group/assistant-row"]') : null).slice(0, 80);
                    if (w + "|" + u + "|" + a === base) dupIdx++;
                }
            }
        }
        return base + "#" + dupIdx;
    }

    function snapStorageKey(sid) {
        return "zcode-soul-graceful-usage-snaps:" + (sid || "default");
    }

    function loadSnapshotStore(sid) {
        snapshotStore = Object.create(null);
        try {
            var raw = window.sessionStorage && window.sessionStorage.getItem(snapStorageKey(sid));
            if (!raw) return;
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
                var keys = Object.keys(parsed);
                var start = keys.length > 60 ? keys.length - 60 : 0;
                for (var i = start; i < keys.length; i++) {
                    snapshotStore[keys[i]] = parsed[keys[i]];
                }
            }
        } catch (err) {}
    }

    function persistSnapshotStore() {
        try {
            var sid = util.currentSessionId() || "default";
            if (window.sessionStorage) {
                window.sessionStorage.setItem(snapStorageKey(sid), JSON.stringify(snapshotStore));
            }
        } catch (err) {}
    }

    function saveTurnSnapshot(turnKey, snapData) {
        if (!turnKey || !snapData) return;
        var prev = snapshotStore[turnKey];
        if (prev) {
            // 已锁定某回合 turnId 后，禁止被下一回合（新 turnId）的早到 SSE 覆盖
            if (prev.turnId && snapData.turnId && prev.turnId !== snapData.turnId) return;
            var prevReq = prev.stats && prev.stats.totals ? prev.stats.totals.requests || 0 : 0;
            var nextReq = snapData.stats && snapData.stats.totals ? snapData.stats.totals.requests || 0 : 0;
            if (nextReq < prevReq) return;
        }
        snapshotStore[turnKey] = snapData;
        var keys = Object.keys(snapshotStore);
        if (keys.length > 60) {
            delete snapshotStore[keys[0]];
        }
        persistSnapshotStore();
    }

    function buildSnapshotNode(snapData) {
        var snap = document.createElement("div");
        snap.setAttribute("data-zcode-soul-graceful-usage-snapshot", "1");

        var tp = document.createElement("button");
        tp.type = "button";
        tp.className = "pill";
        tp.setAttribute("aria-haspopup", "dialog");
        tp.innerHTML = ICON_GAUGE + '<span class="label"></span>';
        setLabel(tp, snapData.timeParts || ["0 轮"]);
        tp.setAttribute("aria-label", (snapData.timeParts || []).join(" · "));

        var up = document.createElement("button");
        up.type = "button";
        up.className = "pill";
        up.setAttribute("aria-haspopup", "dialog");
        up.innerHTML = ICON_DATABASE + '<span class="label"></span>';
        setLabel(up, snapData.usageParts || ["0 tok"]);
        up.setAttribute("aria-label", (snapData.usageParts || []).join(" · "));

        tp.addEventListener("click", function (e) {
            e.stopPropagation();
            openPill === "time" && openAnchor === tp ? closePanel() : openPanel("time", tp, snapData.stats || null);
        });
        up.addEventListener("click", function (e) {
            e.stopPropagation();
            openPill === "usage" && openAnchor === up ? closePanel() : openPanel("usage", up, snapData.stats || null);
        });

        snap.appendChild(tp);
        snap.appendChild(up);
        return snap;
    }

    // 巡检页面上所有历史「已工作」行：若曾记录过该轮快照但因 React 重建/切换丢失，自动补挂恢复
    function reconcileSnapshots(force) {
        var now = Date.now();
        if (!force && now - lastReconcileAt < 350) return;
        lastReconcileAt = now;
        var doneList = getDoneButtons();
        if (!doneList.length) return;
        if (card && card.tagName === "BUTTON" && card.isConnected && lastGoodSnap) {
            var curKey = getTurnKey(card, doneList);
            if (curKey && curKey !== lastCardKey) {
                lastCardKey = curKey;
                saveTurnSnapshot(curKey, lastGoodSnap);
            }
        }
        var seenCount = Object.create(null);
        for (var i = 0; i < doneList.length; i++) {
            var btn = doneList[i];
            var workText = (btn.textContent || "").replace(/\s+/g, " ").trim();
            var msg = btn.closest ? btn.closest(".history-message") : null;
            var userText = cleanText(msg ? msg.querySelector('[class*="group/user-row"]') : null).slice(0, 60);
            var asstText = cleanText(msg ? msg.querySelector('[class*="group/assistant-row"]') : null).slice(0, 80);
            var base = workText + "|" + userText + "|" + asstText;
            var dupIdx = seenCount[base] || 0;
            seenCount[base] = dupIdx + 1;
            var turnKey = base + "#" + dupIdx;

            if (btn === card) continue;
            var snapData = snapshotStore[turnKey];
            if (!snapData) continue;

            var parent = btn.parentElement;
            if (!parent) continue;
            var next = btn.nextElementSibling;
            if (next && next.getAttribute("data-zcode-soul-graceful-usage-snapshot") === "1") {
                if (!btn.hasAttribute("data-zcode-soul-graceful-usage-snap-col")) {
                    btn.setAttribute("data-zcode-soul-graceful-usage-snap-col", "1");
                }
                if (!parent.hasAttribute("data-zcode-soul-graceful-usage-snap-host")) {
                    parent.setAttribute("data-zcode-soul-graceful-usage-snap-host", "1");
                }
                continue;
            }
            var extraSnaps = parent.querySelectorAll("[data-zcode-soul-graceful-usage-snapshot='1']");
            for (var ei = 0; ei < extraSnaps.length; ei++) extraSnaps[ei].remove();
            btn.removeAttribute("data-zcode-soul-graceful-usage-col");
            btn.setAttribute("data-zcode-soul-graceful-usage-snap-col", "1");
            parent.removeAttribute("data-zcode-soul-graceful-usage-host");
            parent.setAttribute("data-zcode-soul-graceful-usage-snap-host", "1");
            var snapNode = buildSnapshotNode(snapData);
            if (btn.nextSibling) parent.insertBefore(snapNode, btn.nextSibling);
            else parent.appendChild(snapNode);
        }
    }

    function clearLiveMarks() {
        if (liveHost && liveHost.getAttribute("data-zcode-soul-graceful-usage-host") === "live") {
            liveHost.removeAttribute("data-zcode-soul-graceful-usage-host");
        }
        if (liveCol && liveCol.getAttribute("data-zcode-soul-graceful-usage-col") === "live") {
            liveCol.removeAttribute("data-zcode-soul-graceful-usage-col");
            liveCol.style.removeProperty("--zcode-soul-live-offset");
        }
        liveHost = null;
        liveCol = null;
    }

    // 动态测量「工作中」容器相对聊天消息内容区（.history-message 含 padding-left）的左边缘偏移，
    // 保证「已工作」与「工作中」右侧的用量条左边界精确垂直对齐
    function getLiveLeftOffset(liveBtn) {
        var parent = liveBtn && liveBtn.parentElement;
        if (!parent) return 0;
        var hist = document.querySelector(".history-message");
        if (!hist) return 0;
        var histStyle = window.getComputedStyle ? window.getComputedStyle(hist) : null;
        var padLeft = histStyle ? parseFloat(histStyle.paddingLeft) || 0 : 0;
        var contentLeft = hist.getBoundingClientRect().left + padLeft;
        var diff = Math.round(contentLeft - parent.getBoundingClientRect().left);
        return diff > 0 && diff < 32 ? diff : 0;
    }

    function syncLiveOffset(spot) {
        if (!spot || !spot.btn || spot.btn.getAttribute("data-zcode-soul-graceful-usage-col") !== "live") return;
        var offset = getLiveLeftOffset(spot.btn);
        var nextVal = offset + "px";
        if (spot.btn.style.getPropertyValue("--zcode-soul-live-offset") !== nextVal) {
            spot.btn.style.setProperty("--zcode-soul-live-offset", nextVal);
        }
    }

    function applySpotLayout(spot) {
        if (!spot || !spot.btn || !spot.parent) return;
        if (spot.btn.tagName === "BUTTON") {
            spot.parent.setAttribute("data-zcode-soul-graceful-usage-host", "done");
            spot.btn.setAttribute("data-zcode-soul-graceful-usage-col", "done");
        } else {
            liveHost = spot.parent;
            liveCol = spot.btn;
            spot.parent.setAttribute("data-zcode-soul-graceful-usage-host", "live");
            spot.btn.setAttribute("data-zcode-soul-graceful-usage-col", "live");
            syncLiveOffset(spot);
        }
    }

    function remount() {
        var doneList = getDoneButtons();
        var spot = locateWorkHeader();
        if (spot) {
            if (card && card !== spot.btn && card.tagName === "BUTTON" && lastGoodSnap) {
                var prevKey = lastCardKey || getTurnKey(card, doneList);
                if (prevKey) saveTurnSnapshot(prevKey, lastGoodSnap);
            }
            if (liveCol && liveCol !== spot.btn) {
                clearLiveMarks();
            }
            var staleInTarget = spot.parent.querySelectorAll("[data-zcode-soul-graceful-usage-snapshot='1']");
            for (var si = 0; si < staleInTarget.length; si++) staleInTarget[si].remove();
            card = spot.btn;
            applySpotLayout(spot);
            if (root.previousElementSibling !== spot.btn) {
                if (spot.btn.nextSibling) spot.parent.insertBefore(root, spot.btn.nextSibling);
                else spot.parent.appendChild(root);
            }
            if (card.tagName === "BUTTON") {
                lastCardKey = getTurnKey(card, doneList);
                if (lastCardKey && lastGoodSnap) {
                    saveTurnSnapshot(lastCardKey, lastGoodSnap);
                }
            } else {
                lastCardKey = null;
            }
        }
        reconcileSnapshots(true);
        if (!panel.isConnected) document.body.appendChild(panel);
        if (!style.isConnected) document.head.appendChild(style);
        updateVisibility();
        return root.isConnected;
    }

    // React 会随会话切换重建输入框：结构断了立即重挂；否则只低频复核可见性。
    // 同时侦测会话切换（data-session-id 变化）：清空旧会话数据并重建数据通道
    var lastSessionId = util.currentSessionId();
    loadSnapshotStore(lastSessionId);

    function clearAllDomSnapshots() {
        var snaps = document.querySelectorAll("[data-zcode-soul-graceful-usage-snapshot='1']");
        for (var i = 0; i < snaps.length; i++) snaps[i].remove();
        var hosts = document.querySelectorAll("[data-zcode-soul-graceful-usage-snap-host='1']");
        for (var j = 0; j < hosts.length; j++) hosts[j].removeAttribute("data-zcode-soul-graceful-usage-snap-host");
        var cols = document.querySelectorAll("[data-zcode-soul-graceful-usage-snap-col='1']");
        for (var k = 0; k < cols.length; k++) cols[k].removeAttribute("data-zcode-soul-graceful-usage-snap-col");
    }

    function handleSessionChange() {
        stats = null;
        lastGoodSnap = null;
        card = null;
        lastCardKey = null;
        clearLiveMarks();
        clearAllDomSnapshots();
        closePanel();
        renderPills();
        loadSnapshotStore(lastSessionId);
        // SSE 按连接建立时的会话分流，切换后必须重连；轮询模式下 refresh 动态取当前会话，无需处理
        closeStatsStream();
        startStatsStream();
        refresh();
        reconcileSnapshots(true);
    }

    function sync() {
        var sid = util.currentSessionId();
        if (sid !== lastSessionId) {
            lastSessionId = sid;
            handleSessionChange();
        }
        if (!style.isConnected) document.head.appendChild(style);
        var spot = locateWorkHeader();
        if (!root.isConnected || !card || !card.isConnected || root.previousElementSibling !== card || (spot && spot.btn !== card)) {
            remount();
            return;
        }
        if (spot) syncLiveOffset(spot);
        reconcileSnapshots(false);
        if (Date.now() - lastVisibilityAt >= 250) updateVisibility();
    }

    var syncQueued = false;
    function scheduleSync() {
        if (disposed || syncQueued) return;
        syncQueued = true;
        var raf = window.requestAnimationFrame || function (fn) { return setTimeout(fn, 16); };
        raf(function () {
            syncQueued = false;
            if (disposed) return; // teardown 前已入队的回调：实例已卸载，不得再重挂
            try { sync(); } catch (err) { /* 静默失败，不影响宿主页面 */ }
        });
    }

    remount();
    refresh();
    startStatsStream();

    // 观察结构变化即时重挂，替代 1.5s 轮询；事件按帧合并，快路径为 O(1) 属性读取。
    // 同时监听 data-session-id 属性变化：会话容器原地改属性（而非重建节点）时也能触发切换检测
    var observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["data-session-id"],
    });

    // 低频兜底：会话切换只落在 localStorage（DOM 无 data-session-id 属性的窗口）时
    // MutationObserver 不会触发，定时器保证切换最迟 2 秒被感知并重建数据通道
    var syncTimer = setInterval(scheduleSync, 2000);

    host.registry[ID] = {
        version: VERSION,
        remount: remount,
        teardown: function () {
            disposed = true;
            clearLiveMarks();
            root.remove();
            panel.remove();
            style.remove();
            document.removeEventListener("pointerdown", onDocPointerDown, true);
            document.removeEventListener("keydown", onDocKeyDown);
            observer.disconnect();
            if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
            closeStatsStream();
            if (fallbackTimer) { clearInterval(fallbackTimer); fallbackTimer = null; }
            delete host.registry[ID];
        }
    };
})();
