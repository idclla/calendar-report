
document.addEventListener("DOMContentLoaded", () => {
    const loginForm = document.getElementById("loginForm");
    const userInput = document.getElementById("user");
    const passwordInput = document.getElementById("password");
    const togglePassword = document.getElementById("togglePassword");
    const formError = document.getElementById("formError");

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

    // Demo login.
    loginForm.addEventListener("submit", event => {
        event.preventDefault();

        const username = userInput.value.trim();
        const password = passwordInput.value;

        clearError();

        if (!username || !password) {
            formError.textContent =
                "Please enter your username and password.";
            return;
        }

        if (password.length < 6) {
            formError.textContent =
                "Your password must contain at least 6 characters.";
            passwordInput.focus();
            return;
        }

        // Front-end demo only. This does not authenticate credentials.
        window.location.href = "../Dashboard/dashboard.html";
    });

    // Forgot password.
    forgotPassword.addEventListener("click", event => {
        event.preventDefault();

        const email = emailInput.value.trim();

        clearError();

        if (!email) {
            formError.textContent =
                "Please enter your email address first.";
            emailInput.focus();
            return;
        }

        if (!emailInput.checkValidity()) {
            formError.textContent =
                "Please enter a valid email address.";
            emailInput.focus();
            return;
        }

        formError.style.color = "#777777";
        formError.textContent =
            "Password reset is not available in this demo.";
    });

    // Sign up.
    if (signupLink) {
        signupLink.addEventListener("click", event => {
            event.preventDefault();

            formError.style.color = "#777777";
            formError.textContent =
                "Registration is not available in this demo.";
        });
    }
});
