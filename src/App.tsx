import React from 'react';
import { PosTerminal } from '@/components/PosTerminal';

export const App: React.FC = () => {
  return (
    <main className="h-screen w-screen overflow-hidden bg-pos-bg text-slate-100">
      <PosTerminal />
    </main>
  );
};

export default App;
