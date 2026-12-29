// The reader of an exported session. The page is complete without it; this adds branches, search, filters and themes.
// It only shows, hides and marks what the page holds. Text of the session is never made into HTML here.
(() => {
	"use strict";
	const all = (selector, from = document) => Array.from(from.querySelectorAll(selector));
	const one = id => document.getElementById(id);
	const saved = {
		get(key) { try { return localStorage.getItem(key); } catch { return null; } },
		set(key, value) { try { localStorage.setItem(key, value); } catch {} },
	};

	const themes = one("theme-select");
	const showTheme = theme => {
		if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
		else delete document.documentElement.dataset.theme;
		themes.value = theme;
	};
	const kept = saved.get("omp-export-theme");
	showTheme(kept === "light" || kept === "dark" ? kept : "auto");
	themes.addEventListener("change", () => { showTheme(themes.value); saved.set("omp-export-theme", themes.value); });

	for (const time of all("time[datetime]")) {
		const at = new Date(time.dateTime);
		if (Number.isNaN(at.getTime())) continue;
		time.textContent = time.dataset.date === undefined
			? at.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
			: at.toLocaleString();
	}

	const sessions = all(".session").map(view => {
		const tree = document.querySelector(`.tree[data-session="${Number(view.dataset.session)}"]`);
		const rows = all(".tree-node", tree).map(row => ({
			row,
			entry: Number(row.dataset.n),
			kind: row.dataset.kind,
			labeled: row.dataset.labeled !== undefined,
			target: row.getAttribute("href").slice(1),
			words: null,
		}));
		return {
			view,
			tree,
			rows,
			parents: tree.dataset.parents.split(" ").map(Number),
			entries: new Map(all(".entry", view).map(entry => [Number(entry.dataset.n), entry])),
			first: Number(tree.dataset.leaf),
			leaf: Number(tree.dataset.leaf),
			scroll: 0,
		};
	});
	const content = one("content");
	const search = one("tree-search");
	let shown = sessions[0];
	let filter = "default";
	let chosen = "";

	const pathTo = (session, leaf) => {
		const path = new Set();
		for (let at = leaf; at >= 0 && at < session.parents.length && !path.has(at); at = session.parents[at]) path.add(at);
		return path;
	};
	const wordsOf = (session, item) => {
		if (item.words === null) item.words = `${item.row.textContent} ${document.getElementById(item.target)?.textContent ?? ""}`.toLowerCase();
		return item.words;
	};
	const passes = item => {
		switch (filter) {
			case "all": return true;
			case "labeled-only": return item.labeled;
			case "user-only": return item.kind === "user";
			case "no-tools": return item.kind !== "setting" && item.kind !== "tool" && item.kind !== "silent";
			default: return item.kind !== "setting" && item.kind !== "silent";
		}
	};
	const showRows = () => {
		const path = pathTo(shown, shown.leaf);
		const wanted = search.value.toLowerCase().split(/\s+/).filter(Boolean);
		let count = 0;
		for (const item of shown.rows) {
			const visible = item.entry === shown.leaf || (passes(item) && wanted.every(word => wordsOf(shown, item).includes(word)));
			const onPath = path.has(item.entry);
			item.row.hidden = !visible;
			item.row.classList.toggle("in-path", onPath);
			item.row.classList.toggle("active", item.target === chosen);
			item.row.querySelector(".tree-marker").textContent = onPath ? "•" : " ";
			if (visible) count += 1;
		}
		one("tree-status").textContent = `${count} / ${shown.rows.length} rows`;
	};
	const showEntries = () => {
		const path = pathTo(shown, shown.leaf);
		for (const [n, entry] of shown.entries) entry.hidden = !path.has(n);
		shown.view.querySelector(".empty-session").hidden = Array.from(shown.entries.keys()).some(n => path.has(n));
	};
	const showSession = session => {
		shown.scroll = content.scrollTop;
		shown = session;
		for (const other of sessions) {
			other.view.hidden = other !== session;
			other.tree.hidden = other !== session;
		}
		for (const link of all(".session-link")) {
			if (Number(link.dataset.session) === sessions.indexOf(session)) link.setAttribute("aria-current", "page");
			else link.removeAttribute("aria-current");
		}
		search.value = "";
		chosen = "";
		showRows();
		showEntries();
		content.scrollTop = session.scroll;
	};
	/** Shows the element `id` of the page, on the branch that it is part of. */
	const go = id => {
		const target = document.getElementById(id);
		const view = target?.closest(".session");
		const session = sessions.find(s => s.view === view);
		if (!session) return false;
		if (session !== shown) showSession(session);
		const entry = Number(target.closest(".entry")?.dataset.n ?? -1);
		if (entry >= 0 && !pathTo(shown, shown.leaf).has(entry)) shown.leaf = entry;
		chosen = id;
		showRows();
		showEntries();
		target.scrollIntoView({ block: "center" });
		target.classList.add("highlight");
		setTimeout(() => target.classList.remove("highlight"), 2000);
		return true;
	};

	const openSidebar = open => {
		one("sidebar").classList.toggle("open", open);
		one("sidebar-overlay").classList.toggle("open", open);
	};
	one("hamburger").addEventListener("click", () => openSidebar(true));
	one("sidebar-close").addEventListener("click", () => openSidebar(false));
	one("sidebar-overlay").addEventListener("click", () => openSidebar(false));

	one("tree-container").addEventListener("click", event => {
		const row = event.target.closest(".tree-node");
		if (!row || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		// As in omp, choosing an entry shows the conversation up to it.
		shown.leaf = Number(row.dataset.n);
		chosen = row.getAttribute("href").slice(1);
		if (!go(chosen)) { showRows(); showEntries(); }
		try { history.replaceState(null, "", `#${chosen}`); } catch {}
	});
	one("session-list").addEventListener("click", event => {
		const link = event.target.closest(".session-link");
		if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
		event.preventDefault();
		showSession(sessions[Number(link.dataset.session)]);
		openSidebar(false);
	});
	one("home-link").addEventListener("click", event => { event.preventDefault(); showSession(sessions[0]); });
	document.addEventListener("click", event => {
		const agent = event.target.closest("a.open-agent");
		if (agent) { event.preventDefault(); showSession(sessions[Number(agent.dataset.session)]); return; }
		if (event.target.matches(".message-image")) {
			one("modal-image").src = event.target.src;
			one("image-modal").classList.add("open");
		} else if (event.target.closest("#image-modal")) one("image-modal").classList.remove("open");
	});
	search.addEventListener("input", showRows);
	for (const button of all(".filter-btn")) button.addEventListener("click", () => {
		for (const other of all(".filter-btn")) other.classList.toggle("active", other === button);
		filter = button.dataset.filter;
		showRows();
	});

	const toggled = { t: false, o: false };
	document.addEventListener("keydown", event => {
		const target = event.target;
		if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
		if (target.matches?.("input, textarea, select")) return;
		const key = event.key.toLowerCase();
		if (key === "escape") {
			one("image-modal").classList.remove("open");
			if (one("sidebar").classList.contains("open")) { openSidebar(false); return; }
			search.value = "";
			chosen = "";
			shown.leaf = shown.first;
			showRows();
			showEntries();
			content.scrollTop = content.scrollHeight;
		} else if (key === "t" || key === "o") {
			event.preventDefault();
			toggled[key] = !toggled[key];
			for (const part of all(key === "t" ? "details.thinking-block" : "details.tool-output, details.compaction", shown.view)) part.open = toggled[key];
		}
	});

	const follow = () => location.hash.length > 1 && go(location.hash.slice(1));
	addEventListener("hashchange", follow);
	showSession(sessions[0]);
	follow();
})();
