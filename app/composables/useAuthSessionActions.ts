export function useAuthSessionActions() {
  const { session, status, loggedIn, fetch: fetchSession } = useUserSession();
  const apiFetch = useGitPulseApiFetch();

  async function refreshSession() {
    await fetchSession();
    // A failed refresh can leave the previous user in the session.
    return status.value === 'success' && loggedIn.value;
  }

  async function signInWithPat(token: string) {
    await apiFetch('/auth/pat', { method: 'POST', body: { token } });
    return refreshSession();
  }

  async function unlock(body?: { password: string; remember: boolean }) {
    await apiFetch('/auth/unlock', { method: 'POST', body: body ?? {} });
    return refreshSession();
  }

  async function logout() {
    await apiFetch('/auth/logout', { method: 'POST' });
    // The route already cleared the server session and the remember-device cookie.
    session.value = null;
  }

  return { signInWithPat, unlock, logout };
}
