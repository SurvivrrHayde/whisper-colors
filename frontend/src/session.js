// src/session.js
import React, { createContext, useContext, useEffect, useState, useCallback } from "react";
const API = "http://localhost:8000";
const SessionCtx = createContext(null);

export function SessionProvider({ children }) {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const r = await fetch(`${API}/api/guest/init`, { method: "POST", credentials: "include" });
      const d = await r.json();
      setMe(d);
    } catch (e) {
      console.error("session refresh failed", e);
      setMe(null);
    } finally {
      setReady(true);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function login(handle, password) {
    const r = await fetch(`${API}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ handle, password })
    });
    if (!r.ok) throw new Error(await r.text());
    await refresh();
  }

  async function signup(handle, password) {
    const r = await fetch(`${API}/api/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ handle, password })
    });
    if (!r.ok) throw new Error(await r.text());
    await refresh();
  }

  async function logout() {
    await fetch(`${API}/api/logout`, { method: "POST", credentials: "include" });
    await refresh();
  }

  return (
    <SessionCtx.Provider value={{ me, ready, login, signup, logout, refresh }}>
      {children}
    </SessionCtx.Provider>
  );
}

export function useSession(){ return useContext(SessionCtx); }
