(async function () {
  const LOGIN_PAGE = 'residents.html';
  const goLogin = () => window.location.replace(LOGIN_PAGE);

  if (!window.db) return goLogin();

  try {
    const { data: { session } } = await window.db.auth.getSession();
    if (!session) return goLogin();
    document.documentElement.classList.remove('auth-pending');
  } catch (e) {
    return goLogin();
  }

  // Logged out in this or another tab → kick out immediately
  window.db.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') goLogin();
  });

  // Back button after logout (browser cache)
  window.addEventListener('pageshow', async (e) => {
    if (!e.persisted) return;
    const { data: { session } } = await window.db.auth.getSession();
    if (!session) goLogin();
  });
})();