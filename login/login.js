document.addEventListener("DOMContentLoaded", () => {
    const loginForm = document.getElementById("loginForm");
    const userInput = document.getElementById("user");
    const passwordInput = document.getElementById("password");
    const togglePassword = document.getElementById("togglePassword");
    const formError = document.getElementById("formError");

    // Never let the browser submit this form itself (it would put the password in the URL).
    loginForm.addEventListener("submit", event => event.preventDefault());

    // Stop here with a visible message if the shared scripts didn't load.
    if (typeof Auth === "undefined") {
        formError.textContent =
            "auth.js didn't load. Check that accounts.js and auth.js are in the project root.";
        console.error("Auth is not defined. Check the ../accounts.js and ../auth.js script paths in login.html.");
        return;
    }

    // Already signed in on this tab: go straight to the right page.
    const existing = Auth.current();
    if (existing) {
        window.location.replace(Auth.homeFor(existing.role, "../"));
        return;
    }

    // Show / hide password.
    togglePassword.addEventListener("click", () => {
        const showPassword = passwordInput.type === "password";

        passwordInput.type = showPassword ? "text" : "password";

        togglePassword.setAttribute(
            "aria-label",
            showPassword ? "Hide password" : "Show password"
        );

        togglePassword.innerHTML = showPassword
            ? `
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M3 3L21 21"></path>
                    <path d="M10.6 10.6A2 2 0 0 0 13.4 13.4"></path>
                    <path d="M9.9 5.7A10.5 10.5 0 0 1 12 5.5 10.5 10.5 0 0 1 21.5 12"></path>
                    <path d="M2.5 12S6 18.5 12 18.5C13.5 18.5 14.9 18.1 16.1 17.4"></path>
                </svg>
            `
            : `
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"></path>
                    <circle cx="12" cy="12" r="3"></circle>
                </svg>
            `;
    });

    // Clear validation message when the user edits either field.
    function clearError() {
        formError.textContent = "";
        formError.style.color = "#c43d3d";
    }

    userInput.addEventListener("input", clearError);
    passwordInput.addEventListener("input", clearError);

    // Sign in.
    loginForm.addEventListener("submit", () => {
        const email = userInput.value.trim();
        const password = passwordInput.value;

        clearError();

        if (!email || !password) {
            formError.textContent = "Please enter your email and password.";
            return;
        }

        const result = Auth.login(email, password);

        if (!result) {
            formError.textContent = "That email or password is incorrect.";
            passwordInput.value = "";
            passwordInput.focus();
            return;
        }

        window.location.href = Auth.homeFor(result.role, "../");
    });
});