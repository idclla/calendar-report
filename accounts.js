/* accounts.js */

/* Built-in logins. Loaded by login.html before auth.js.
   Admin accounts exist only here: they can't be created, edited or deleted from the app.
   Project managers, executives and clients are created from the Admin page. */

const ADMIN_ACCOUNTS = [
    { name: 'Administrator', email: 'admin@1pt.com.au', password: 'admin2026' }
];

/* Optional: logins that should always exist as project managers (they are added to the app on first sign-in).
   Example: { name: 'Jane Cruz', email: 'jane@1pt.com.au', password: 'ChangeMe123' } */
const PM_ACCOUNTS = [
    { name: 'Jiko Aries', email: 'jiko@1pt.com.au', password: 'jiko2026' },
   { name: 'Iricka Insuma', email: 'iricka@1pt.com.au', password: 'iricka2026' }
];

const EXEC_ACCOUNTS = [
    { name: 'Kerim El Gabaili', email: 'kerim@1pt.com.au', password: 'kerim2026' },
    { name: 'Yesmein Bardough', email: 'yesmein@1pt.com.au', password: 'yesmein2026' }
];//