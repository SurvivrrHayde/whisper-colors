// src/App.js
import React from 'react';
import { Routes, Route } from 'react-router-dom';
import { SessionProvider } from './session';
import NavBar from './components/NavBar';
import Board from './pages/Board';
import Studio from './pages/Studio';
import Auth from './pages/Auth';
import Player from './pages/Player';
import Profile from './pages/Profile';

function AppShell(){
  return (
    <div>
      <NavBar />
      <div className="container">
        <Routes>
          <Route path="/" element={<Board />} />
          <Route path="/create" element={<Studio />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/play/:id" element={<Player />} />
          <Route path='/u/:handle' element={<Profile />} />
        </Routes>
      </div>
    </div>
  );
}

export default function App(){
  return (
    <SessionProvider>
      <AppShell />
    </SessionProvider>
  );
}
