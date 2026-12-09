
/* =========================================
   ONEPOINT — SHARED THEME CONTROLLER
   Saves the theme across all OnePoint pages.
========================================= */

(function () {
    'use strict';

    const THEME_KEY = 'onepoint-theme';
    const root = document.documentElement;

    function getSavedTheme() {
        try {
            return localStorage.getItem(THEME_KEY) || 'light';
        } catch (error) {
            return 'light';
        }
    }

    function applyTheme(theme) {
        const selectedTheme = theme === 'dark' ? 'dark' : 'light';

        root.setAttribute('data-theme', selectedTheme);

        try {
            localStorage.setItem(THEME_KEY, selectedTheme);
        } catch (error) {
            console.warn('Could not save the theme preference.', error);
        }

        updateToggleButton();
    }

    function updateToggleButton() {
        const button = document.getElementById('themeToggle');

        if (!button) return;

        const isDark = root.getAttribute('data-theme') === 'dark';

        button.setAttribute(
            'aria-label',
            isDark ? 'Switch to light mode' : 'Switch to dark mode'
        );

        button.setAttribute(
            'title',
            isDark ? 'Light mode' : 'Dark mode'
        );

        button.setAttribute('aria-pressed', String(isDark));
    }

    function toggleTheme() {
        const isDark = root.getAttribute('data-theme') === 'dark';
        applyTheme(isDark ? 'light' : 'dark');
    }

    // Apply the saved theme immediately, before the page is displayed.
    applyTheme(getSavedTheme());

    // Make the controller available to other OnePoint scripts if needed.
    window.OnePointTheme = {
        apply: applyTheme,
        toggle: toggleTheme,
        get: getSavedTheme
    };

    // Connect the dashboard button once the page is ready.
    document.addEventListener('DOMContentLoaded', function () {
        const button = document.getElementById('themeToggle');

        if (button) {
            button.addEventListener('click', toggleTheme);
        }

        updateToggleButton();
    });

    // Keep other open OnePoint tabs in sync if the theme changes.
    window.addEventListener('storage', function (event) {
        if (event.key === THEME_KEY) {
            applyTheme(event.newValue || 'light');
        }
    });

})();
