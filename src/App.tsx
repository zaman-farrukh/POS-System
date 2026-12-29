import React from 'react';
import { PosTerminal } from '@/components/PosTerminal';

export const App: React.FC = () => {
  return (
    <main className="h-[100dvh] w-full overflow-hidden bg-pos-bg text-pos-text">
      <PosTerminal />
    </main>
  );
};

export default App;
