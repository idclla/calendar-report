
(function () {
    const script = document.currentScript;

    if (!script || !script.src) {
        console.error("Unable to locate sidebar.js.");
        return;
    }

    const root = new URL(".", script.src).href;

    // PAGE URLS
    const dashboardUrl = new URL("Dashboard/dashboard.html", root).href;
    const calendarUrl = new URL("Calendar/calendar.html", root).href;
    const loginUrl = new URL("login/login.html", root).href;

    // LOGO URLS
    const expandedLogoUrl = new URL("img/Asset1.svg", root).href;
    const collapsedLogoUrl = new URL("img/logo.png", root).href;

    // SVG ICON GENERATOR
    const icon = (paths) => `
        <svg viewBox="0 0 24 24"
             fill="none"
             stroke="currentColor"
             stroke-width="1.7"
             stroke-linecap="round"
             stroke-linejoin="round"
             aria-hidden="true">
            ${paths}
        </svg>
    `;

    const calendarIcon = `
        <rect x="3.5" y="4.5" width="17" height="16" rx="2"/>
        <path d="M7.5 2.5v4M16.5 2.5v4M3.5 9h17"/>
        <path d="M8 13h2M14 13h2M8 16.5h2M14 16.5h2"/>
    `;

    const dashboardIcon = `
        <rect x="3" y="3" width="7" height="7" rx="1.5"/>
        <rect x="14" y="3" width="7" height="7" rx="1.5"/>
        <rect x="3" y="14" width="7" height="7" rx="1.5"/>
        <rect x="14" y="14" width="7" height="7" rx="1.5"/>
    `;

    // WORLD CLOCK LOCATIONS
    const zones = [
        { city: "Philippines", code: "PH", tz: "Asia/Manila", home: true },
        { city: "Sydney", code: "SYD", tz: "Australia/Sydney" },
        { city: "Melbourne", code: "MEL", tz: "Australia/Melbourne" },
        { city: "Brisbane", code: "BNE", tz: "Australia/Brisbane" }
    ];

    const clockRows = zones.map(zone => `
        <div class="clock-row${zone.home ? " home" : ""}"
             data-tz="${zone.tz}">

            <div class="clock-place">
                <strong class="clock-city">${zone.city}</strong>
                <span class="clock-code">${zone.code}</span>
                <small class="clock-date">--</small>
            </div>

            <div class="clock-time">
                <span class="clock-hm">--:--</span>
                <span class="clock-sec">:--</span>
                <span class="clock-ampm"></span>
            </div>

        </div>
    `).join("");

    // SIDEBAR HTML
    const html = `
        <aside class="sidebar" id="sidebar">

            <!-- BRAND HEADER -->
            <div class="sidebar-header">

                <a href="${dashboardUrl}"
                   class="sidebar-brand"
                   aria-label="OnePoint Dashboard">

                    <img
                        id="sidebarLogo"
                        src="${expandedLogoUrl}"
                        alt="OnePoint Logo"
                    >

                </a>

            </div>

            <!-- NAVIGATION -->
            <div class="sidebar-content">

                <p class="section-label">WORKSPACE</p>

                <nav class="nav-menu">

                    <a href="${dashboardUrl}"
                       class="nav-link"
                       data-page="dashboard">

                        ${icon(dashboardIcon)}

                        <span>Dashboard</span>

                    </a>

                    <a href="${calendarUrl}"
                       class="nav-link"
                       data-page="calendar">

                        ${icon(calendarIcon)}

                        <span>Calendar</span>

                    </a>

                </nav>

            </div>

            <!-- WORLD CLOCK -->
            <div class="sidebar-clock"
                 role="group"
                 aria-label="World clock">

                <p class="clock-label">TIME &amp; DATE</p>

                ${clockRows}

            </div>

            <!-- FOOTER -->
            <div class="sidebar-footer">

                <button class="footer-link"
                        id="collapseBtn"
                        type="button"
                        aria-label="Collapse sidebar"
                        title="Collapse sidebar">

                    ${icon(`
                        <rect x="3" y="4" width="18" height="16" rx="1.5"/>
                        <path d="M9 4v16"/>
                        <path d="m15 9-3 3 3 3"/>
                    `)}

                    <span>Collapse sidebar</span>

                </button>

                <a href="${loginUrl}" class="footer-link logout">

                    ${icon(`
                        <path d="M10 17l5-5-5-5"/>
                        <path d="M15 12H3"/>
                        <path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>
                    `)}

                    <span>Logout</span>

                </a>

            </div>

        </aside>
    `;

    // WORLD CLOCK FUNCTION
    function startClock(container) {

        const rows = [
            ...container.querySelectorAll(".clock-row")
        ].map(row => ({
            row,
            city: row.querySelector(".clock-city").textContent,
            hm: row.querySelector(".clock-hm"),
            sec: row.querySelector(".clock-sec"),
            ampm: row.querySelector(".clock-ampm"),
            date: row.querySelector(".clock-date"),

            formatter: new Intl.DateTimeFormat("en-US", {
                timeZone: row.dataset.tz,
                weekday: "short",
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
                second: "2-digit",
                hour12: true
            })
        }));

        function tick() {

            const now = new Date();

            rows.forEach(item => {

                const parts = {};

                item.formatter.formatToParts(now).forEach(part => {
                    parts[part.type] = part.value;
                });

                const period = (parts.dayPeriod || "").toUpperCase();

                const dateText =
                    `${parts.weekday}, ${parts.month} ${parts.day}`;

                item.hm.textContent =
                    `${parts.hour}:${parts.minute}`;

                item.sec.textContent =
                    `:${parts.second}`;

                item.ampm.textContent = period;
                item.date.textContent = dateText;

                item.row.title =
                    `${item.city}: ${dateText}, ${parts.hour}:${parts.minute}:${parts.second} ${period}`;

            });
        }

        tick();
        setInterval(tick, 1000);
    }

    // INITIALIZE SIDEBAR
    function init() {

        const container =
            document.getElementById("sidebar-container");

        if (!container) {
            console.warn("No #sidebar-container found on this page.");
            return;
        }

        container.innerHTML = html;

        const layout =
            container.closest(".page-layout") || document.body;

        const sidebar =
            container.querySelector("#sidebar");

        const collapseBtn =
            container.querySelector("#collapseBtn");

        const sidebarLogo =
            container.querySelector("#sidebarLogo");

        startClock(container);

        // ACTIVE PAGE DETECTION
        const currentPage = location.pathname
            .split("/")
            .pop()
            .replace(/\.html$/i, "")
            .toLowerCase();

        container.querySelectorAll(".nav-link").forEach(link => {

            if (link.dataset.page === currentPage) {
                link.classList.add("active");
            }

        });

        // SIDEBAR COLLAPSE / EXPAND
        function setCollapsed(collapsed) {

            sidebar.classList.toggle("collapsed", collapsed);

            layout.classList.toggle(
                "sidebar-collapsed",
                collapsed
            );

            // CHANGE LOGO
            sidebarLogo.src = collapsed
                ? collapsedLogoUrl
                : expandedLogoUrl;

            sidebarLogo.alt = collapsed
                ? "OnePoint Icon"
                : "OnePoint Logo";

            const label = collapsed
                ? "Expand sidebar"
                : "Collapse sidebar";

            collapseBtn.setAttribute("aria-label", label);
            collapseBtn.setAttribute("title", label);

            // SAVE SIDEBAR STATE
            try {
                localStorage.setItem(
                    "sidebarCollapsed",
                    String(collapsed)
                );
            } catch (error) {
                console.warn("Unable to save sidebar state.", error);
            }
        }

        // RESTORE PREVIOUS SIDEBAR STATE
        layout.classList.add("no-anim");

        let saved = false;

        try {
            saved =
                localStorage.getItem("sidebarCollapsed") === "true";
        } catch (error) {
            console.warn("Unable to read sidebar state.", error);
        }

        setCollapsed(saved);

        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                layout.classList.remove("no-anim");
            });
        });

        // COLLAPSE BUTTON
        collapseBtn.addEventListener("click", () => {

            const currentlyCollapsed =
                sidebar.classList.contains("collapsed");

            setCollapsed(!currentlyCollapsed);

        });

    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init);
    } else {
        init();
    }

})();
