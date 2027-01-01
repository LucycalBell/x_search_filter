function InitSearchOptions() {
    if (!("showPopover" in HTMLElement.prototype)) return;

    const inputSelector = 'input[data-testid="SearchBox_Search_Input"], form[role="search"] input[role="combobox"][enterkeyhint="search"]';
    const rowSelector = '[data-testid="SearchBox_Search_Input_label"], [data-slot="xds-combobox-input-group"]';
    const periods = {
        "": "指定なし", "1h": "1時間", "3h": "3時間", "12h": "12時間",
        "24h": "24時間", "3d": "3日間", "7d": "7日間", custom: "カスタム"
    };
    const ja = new Intl.DisplayNames("ja", {type: "language"});
    const languageCodes = (
        "ja en ko zh am ar bg bn bo ca cs da de dv el es et fa fi fr gu he hi ht hu hy id is it iu " +
        "ka km kn lo lt lv ml mr my ne nl no or pa pl pt ro ru si sk sl sv ta te th tl tr uk ur vi"
    ).split(" ");
    const languages = {"": "指定なし"};
    for (const code of languageCodes) languages[code] = ja.of(code) + " (" + code + ")";

    // Xのuntilは終了日を含まない。日付だけをUTCで加減算して時差の影響を避ける。
    function shiftDate(value, days) {
        if (!value) return "";
        const date = new Date(value + "T00:00:00Z");
        if (Number.isNaN(date.getTime())) return "";
        date.setUTCDate(date.getUTCDate() + days);
        return date.toISOString().split("T")[0];
    }

    // 引用句、括弧内、ORの両辺は残し、否定形は件数の上限だけを扱う。
    function operators(query) {
        const result = [];
        let depth = 0;
        for (const {0: token, index} of query.matchAll(/"(?:\\.|[^"\\])*("|$)|[()]|[^\s"()]+/g)) {
            if (token === "(") depth++;
            if (token === ")") depth = Math.max(0, depth - 1);
            if (depth || (index && !/\s/.test(query[index - 1]))) continue;
            const match = /^(within_time|lang|since|until):([\w-]+)$/i.exec(token)
                || /^(-?min_(?:faves|retweets)):(\d+)$/i.exec(token);
            const end = index + token.length;
            if (!match || (end < query.length && !/\s/.test(query[end]))) continue;
            if (/^(since|until)$/i.test(match[1]) && !/^\d{4}-\d{2}-\d{2}$/.test(match[2])) continue;
            if (/(?:^|\s)OR\s+$/.test(query.slice(0, index)) || /^\s+OR(?:\s|$)/.test(query.slice(end))) continue;
            result.push({key: match[1].toLowerCase(), value: match[2].toLowerCase(), index, end});
        }
        return result;
    }

    function updateQuery(query, changes) {
        let replacement = Object.entries(changes)
            .filter(([, value]) => value)
            .map(([key, value]) => key + ":" + value).join(" ");
        let result = "";
        let start = 0;
        for (const op of operators(query)) {
            if (!Object.hasOwn(changes, op.key)) continue;
            result += query.slice(start, op.index) + replacement;
            start = op.end;
            if (!replacement && /\s/.test(query[start] || "")) start++;
            replacement = "";
        }
        return (result + query.slice(start) + (replacement ? " " + replacement : "")).trim();
    }

    const toggleStyle = `
        :host { display: flex; align-items: center; flex: none; margin-inline-end: 4px; }
        #toggle {
            background: none; border: 0; padding: 0; cursor: pointer;
            display: grid; place-items: center; width: 36px; height: 36px; margin-block: -4px;
            color: #63798c; border-radius: 50%;
        }
        #toggle::before {
            content: ""; border: 8px solid transparent; border-bottom: 0;
            border-top: 10px solid currentColor;
        }
        #toggle:hover, #toggle[aria-expanded=true] { color: #1684c7; background: #1684c714; }
        #toggle[aria-expanded=true]::before { transform: rotate(180deg); }
    `;
    const panelStyle = `
        :host {
            position: fixed; inset: auto; width: max-content; margin: 0; padding: 0; overflow: visible;
            --line: color-mix(in srgb, CanvasText 24%, Canvas);
            background: Canvas; color: CanvasText; border: 1px solid var(--line);
            font: 13px system-ui, sans-serif; direction: ltr;
            border-radius: 10px; box-shadow: 0 3px 12px #0002;
        }
        :host::before {
            content: ""; position: absolute; left: var(--arrow); top: -5px;
            width: 8px; height: 8px; transform: rotate(45deg); background: inherit;
            border: solid var(--line); border-width: 1px 0 0 1px;
        }
        section {
            display: flex; flex-wrap: wrap; align-items: center; gap: 12px 16px;
            width: 436px; padding: 14px 16px; max-width: calc(100vw - 56px);
            overflow: auto; max-height: var(--height);
        }
        h2 {
            width: 100%; margin: 0; text-align: left; font-size: 12px; font-weight: 600;
            color: color-mix(in srgb, CanvasText 70%, Canvas);
        }
        label, .count { display: flex; align-items: center; gap: 7px; min-width: 0; white-space: nowrap; }
        input, select, button {
            box-sizing: border-box; min-width: 0; min-height: 31px; font: inherit;
            padding: 4px 7px; border: 1px solid var(--line); border-radius: 6px;
        }
        input:invalid { border-color: #d75959; }
        section > label { flex: 2; }
        section > label.language { flex: 3; }
        label > * { flex: 1; }
        section button { padding-inline: 17px; cursor: pointer; }
        section button:disabled { cursor: default; }
        section button:enabled:hover { border-color: GrayText; }
        .row:not([hidden]) {
            display: grid; width: 100%; grid-template-columns: 1.1fr 1fr; gap: 12px 16px;
        }
        .count label { flex: 1; }
        .count input { width: 100%; }
        small { grid-column: 1 / -1; color: #d75959; font-size: inherit; }
        @media (max-width: 500px) {
            section { width: 246px; }
            section > label, section > label.language { flex: 0 0 100%; }
            .row:not([hidden]) { grid-template-columns: 1fr; }
            section button { order: 1; margin-left: auto; }
        }
    `;

    function mount(input, row) {
        const host = document.createElement("xsf-search-options");
        const root = host.attachShadow({mode: "open"});
        function add(parent, tag, text = "") {
            const el = document.createElement(tag);
            el.textContent = text;
            if (tag === "button") el.type = "button";
            parent.append(el);
            return el;
        }
        function select(parent, entries) {
            const el = add(parent, "select");
            for (const [value, label] of Object.entries(entries)) el.add(new Option(label, value));
            return el;
        }

        add(root, "style", toggleStyle);
        const toggle = add(root, "button");
        toggle.id = "toggle";
        toggle.title = "検索オプション";
        toggle.setAttribute("aria-label", toggle.title);
        toggle.setAttribute("aria-expanded", "false");

        // Xの検索フォーム内にフォーカスが残ると公式の検索候補も開くため、
        // 操作パネルはフォームの外に配置する。
        const panel = document.createElement("aside");
        panel.popover = "auto";
        panel.setAttribute("aria-label", toggle.title);
        toggle.popoverTargetElement = panel;
        const panelRoot = panel.attachShadow({mode: "open"});
        add(panelRoot, "style", panelStyle);
        const content = add(panelRoot, "section");
        add(content, "h2", "X検索ミュートツール 検索オプション");
        const period = select(add(content, "label", "期間"), periods);
        const language = select(add(content, "label", "言語"), languages);
        language.parentElement.className = "language";
        const search = add(content, "button", "検索");
        const custom = add(content, "div");
        custom.className = "row";
        const startDate = add(add(custom, "label", "開始日"), "input");
        const endDate = add(add(custom, "label", "終了日"), "input");
        startDate.type = endDate.type = "date";
        startDate.max = endDate.max = "9999-12-31";
        const warning = add(custom, "small", "終了日は開始日以降にしてください。");
        warning.setAttribute("role", "alert");

        const counts = add(content, "div");
        counts.className = "row";
        const filters = [countFilter("いいね数", "min_faves"), countFilter("RP数", "min_retweets")];

        function countFilter(title, key) {
            const group = add(counts, "div");
            group.className = "count";
            const number = add(add(group, "label", title), "input");
            number.type = "number";
            number.inputMode = "numeric";
            number.min = "0";
            number.max = String(Number.MAX_SAFE_INTEGER - 1);
            number.placeholder = "指定なし";
            const comparison = select(group, {min: "以上", max: "以下"});
            comparison.setAttribute("aria-label", title + "の条件");
            const negative = "-" + key;

            // -min_faves:N は N 未満。指定した件数を含めるため上限に1を足す。
            function change() {
                if (!number.validity.valid) return;
                const upper = comparison.value === "max";
                const value = number.valueAsNumber;
                apply({
                    [key]: number.value && !upper ? String(value) : "",
                    [negative]: number.value && upper ? String(value + 1) : ""
                });
            }
            number.oninput = comparison.onchange = change;
            return {
                number,
                restore(current) {
                    const upper = !current[key] && Number(current[negative]) > 0;
                    comparison.value = upper ? "max" : "min";
                    number.value = upper ? Number(current[negative]) - 1 : current[key] || "";
                }
            };
        }

        // 手入力された候補外の言語や期間も、別の条件を操作するまでは維持する。
        function restoreSelection(el, value) {
            el.querySelector("[data-extra]")?.remove();
            el.value = value;
            if (value && !el.value) {
                const option = new Option(value, value);
                option.dataset.extra = "";
                el.add(option);
                el.value = value;
            }
        }

        function validateDates() {
            const invalid = !custom.hidden && startDate.value && endDate.value && startDate.value > endDate.value;
            warning.hidden = !invalid;
            endDate.setCustomValidity(invalid ? warning.textContent : "");
            return custom.hidden || (startDate.validity.valid && endDate.validity.valid);
        }

        function refresh() {
            const current = Object.fromEntries(operators(input.value).map(op => [op.key, op.value]));
            startDate.value = current.since || "";
            endDate.value = shiftDate(current.until, -1);
            restoreSelection(period, startDate.value || endDate.value ? "custom" : current.within_time || "");
            custom.hidden = period.value !== "custom";
            validateDates();
            restoreSelection(language, current.lang || "");
            for (const filter of filters) filter.restore(current);
            search.disabled = !input.value.trim();
        }

        // Reactの管理する検索欄に、フォーカスを移さずに変更を通知する。
        function apply(changes) {
            const next = updateQuery(input.value, changes);
            if (next === input.value) return;
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
            setter.call(input, next);
            input.dispatchEvent(new Event("input", {bubbles: true, composed: true}));
            search.disabled = !next;
        }
        function changePeriod() {
            custom.hidden = period.value !== "custom";
            if (validateDates()) {
                apply({
                    within_time: custom.hidden ? period.value : "",
                    since: custom.hidden ? "" : startDate.value,
                    until: custom.hidden ? "" : shiftDate(endDate.value, 1)
                });
            }
            position();
        }
        period.onchange = changePeriod;
        startDate.oninput = endDate.oninput = changePeriod;
        language.onchange = () => apply({lang: language.value});
        search.onclick = () => {
            if (!custom.hidden && (!startDate.reportValidity() || !endDate.reportValidity())) return;
            if (filters.some(filter => !filter.number.reportValidity())) return;
            const url = new URL("/search", location.origin);
            url.searchParams.set("q", input.value.trim());
            url.searchParams.set("src", "typed_query");
            if (location.pathname === "/search") {
                const params = new URLSearchParams(location.search);
                for (const key of ["f", "pf", "lf"]) {
                    if (params.has(key)) url.searchParams.set(key, params.get(key));
                }
            }
            panel.hidePopover();
            location.assign(url);
        };

        // Xの候補表示やショートカットに干渉しないようにする。
        for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend",
                            "click", "keydown", "input", "change", "focusin", "focusout"]) {
            root.addEventListener(type, event => event.stopPropagation());
            panelRoot.addEventListener(type, event => event.stopPropagation());
        }
        toggle.onpointerdown = () => input.blur();
        toggle.onmousedown = event => event.preventDefault();
        function position() {
            if (!panel.matches(":popover-open")) return;
            const rect = toggle.getBoundingClientRect();
            const center = rect.left + rect.width / 2;
            const top = rect.bottom + 12;
            const left = Math.max(10, Math.min(center + 24, innerWidth - 10) - panel.offsetWidth);
            panel.style.left = left + "px";
            panel.style.top = top + "px";
            panel.style.setProperty("--arrow", (center - left - 5) + "px");
            panel.style.setProperty("--height", Math.max(30, innerHeight - top - 40) + "px");
        }
        panel.addEventListener("beforetoggle", event => {
            toggle.setAttribute("aria-expanded", event.newState === "open");
            if (event.newState !== "open") return;
            input.blur();
            refresh();
            const rgb = getComputedStyle(input).color.match(/\d+/g).map(Number);
            panel.style.colorScheme = rgb[0] + rgb[1] + rgb[2] > 450 ? "dark" : "light";
        });
        panel.addEventListener("toggle", event => {
            if (event.newState !== "open") return;
            position();
            period.focus({preventScroll: true});
        });
        document.body.append(panel);
        row.append(host);
        return {host, panel, position};
    }

    const mounted = new Map();
    function reposition() {
        for (const entry of mounted.values()) entry.position();
    }
    window.addEventListener("resize", reposition);
    document.addEventListener("scroll", reposition, true);

    // 新旧の検索フォームを判別し、SPA遷移や再描画で差し替わった場合は付け直す。
    function sync() {
        for (const [input, {host, panel}] of mounted) {
            if (!host.isConnected || !panel.isConnected || host.parentElement !== input.closest(rowSelector)) {
                panel.remove();
                host.remove();
                mounted.delete(input);
            }
        }
        for (const input of document.querySelectorAll(inputSelector)) {
            const row = input.closest(rowSelector);
            if (row && !mounted.has(input) && row.querySelector(inputSelector) === input) {
                row.querySelector(":scope > xsf-search-options")?.remove();
                mounted.set(input, mount(input, row));
            }
        }
    }
    const observer = new MutationObserver(records => {
        for (const [input, {host, panel}] of mounted) {
            if (!host.isConnected || !panel.isConnected || !host.parentElement.contains(input)) return sync();
        }
        for (const record of records) {
            for (const node of record.addedNodes) {
                if (node instanceof Element && (node.matches(inputSelector) || node.querySelector(inputSelector))) {
                    return sync();
                }
            }
        }
    });
    observer.observe(document.body, {childList: true, subtree: true});
    sync();
}
