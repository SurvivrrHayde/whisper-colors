// src/components/NavBar.js
import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useSession } from "../session";

export default function NavBar(){
  const { me, logout } = useSession();
  const [open, setOpen] = useState(false);
  const nav = useNavigate();

  const isGuest = !me || me.is_guest;

  return (
    <nav className="nav">
      <Link to="/" className="brand">Whisper Colors</Link>
      <div className="spacer" />
      <Link className="btn" to="/create">Create</Link>
      <div className="account">
        <button className="btn" onClick={()=>setOpen(o=>!o)}>
          {isGuest ? 'Sign in' : `@${me?.handle}`}
        </button>
        {open && (
          <div className="menu" onMouseLeave={()=>setOpen(false)}>
            {isGuest ? (
              <Link to="/auth" className="menu-item" onClick={()=>setOpen(false)}>Sign in / Sign up</Link>
            ) : (
              <>
                <button className="menu-item" onClick={()=>{ setOpen(false); nav(`/u/${me?.handle}`); }}>Profile</button>
                <button className="menu-item" onClick={async()=>{ await logout(); setOpen(false); }}>Sign out</button>
              </>
            )}
          </div>
        )}
      </div>
    </nav>
  );
}
