(function () {
	try {
		var hrefs = __HREFS__;
		var landing = __LANDING__;
		document.addEventListener("click", function (event) {
			var link = event.target && event.target.closest ? event.target.closest("#cb-view a[data-value]") : null;
			if (link) localStorage.setItem(__VIEW_STORE__, link.getAttribute("data-value"));
		});
		var pick = localStorage.getItem(__VIEW_STORE__);
		var at = location.pathname;
		while (at.length > 1 && at.charAt(at.length - 1) === "/") at = at.slice(0, -1);
		if (!pick || !hrefs[pick] || at !== landing || hrefs[pick] === at) return;
		location.replace(hrefs[pick]);
	} catch (err) {
		/* A browser that forbids storage still reads the page it asked for. */
	}
})();
