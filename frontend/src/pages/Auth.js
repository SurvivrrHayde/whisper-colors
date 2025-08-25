// src/pages/Auth.js
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '../session';

export default function Auth(){
  const { login, signup } = useSession();
  const [mode, setMode] = useState('login');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();

  async function submit(e){
    e.preventDefault();
    setBusy(true);
    try{
      if (mode==='login') await login(handle, password);
      else await signup(handle, password);
      nav('/'); // session refresh happens in context, nav updates UI
    }catch(err){
      alert(`ERROR\n${err.message||err}`);
    }finally{
      setBusy(false);
    }
  }

  return (
    <div style={{maxWidth:420, margin:"40px auto"}}>
      <h2>{mode === 'login' ? 'Sign in' : 'Create account'}</h2>
      <form onSubmit={submit} style={{display:"grid", gap:12}}>
        <input className="input" placeholder="Handle" value={handle} onChange={e=>setHandle(e.target.value)} required />
        <input className="input" placeholder="Password" type="password" value={password} onChange={e=>setPassword(e.target.value)} required />
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Working…' : (mode==='login'?'Sign in':'Sign up')}</button>
      </form>
      <div style={{marginTop:12, color:"#8a8f98"}}>
        {mode === 'login' ? (
          <>No account? <button className="btn" onClick={()=>setMode('signup')}>Sign up</button></>
        ) : (
          <>Have an account? <button className="btn" onClick={()=>setMode('login')}>Sign in</button></>
        )}
      </div>
    </div>
  );
}
