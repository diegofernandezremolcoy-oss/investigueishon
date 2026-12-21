'use client';

import { useEffect, useState } from 'react';
import { ensureSeeded } from '@/db/database';
import { DashboardView, type NavTab } from '@/features/dashboard/DashboardView';
import { ReviewSessionView } from '@/features/review/ReviewSessionView';
import { ReaderView } from '@/features/reader/ReaderView';
import { FluencyStudioView } from '@/features/fluency/FluencyStudioView';
import { OutputWorkshopView } from '@/features/output/OutputWorkshopView';
import { SettingsView } from '@/features/settings/SettingsView';
import {
  BookOpen,
  Brain,
  Headphones,
  LayoutDashboard,
  MessageSquare,
  Settings,
} from 'lucide-react';

const NAV_ITEMS: Array<{ id: NavTab; label: string; shortLabel: string; icon: typeof Brain }> = [
  { id: 'dashboard', label: 'Panel', shortLabel: 'Panel', icon: LayoutDashboard },
  { id: 'review', label: 'Repaso FSRS', shortLabel: 'FSRS', icon: Brain },
  { id: 'reader', label: 'Lector 98%', shortLabel: 'Lector', icon: BookOpen },
  { id: 'fluency', label: 'Shadowing 4/3/2', shortLabel: 'Fluidez', icon: Headphones },
  { id: 'output', label: 'Escritura & Tutor', shortLabel: 'Output', icon: MessageSquare },
  { id: 'settings', label: 'Ajustes', shortLabel: 'Ajustes', icon: Settings },
];

export function AppShell() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    ensureSeeded()
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  return (
    <div className="min-h-screen bg-[#0b1120] text-slate-100">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#0b1120]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-violet-500 text-sm font-black text-slate-950 shadow">
              LC
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight text-white">LingoCore</div>
              <div className="text-[10px] text-slate-400">SLA Local-First · ES → EN</div>
            </div>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden items-center gap-1 md:flex" aria-label="Navegación principal">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium transition ${
                    active
                      ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40'
                      : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:pb-12">
        {!ready ? (
          <div className="flex min-h-[40vh] items-center justify-center text-sm text-slate-400">
            Inicializando base local IndexedDB (LingoCore)...
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && <DashboardView onNavigate={setActiveTab} />}
            {activeTab === 'review' && <ReviewSessionView />}
            {activeTab === 'reader' && <ReaderView />}
            {activeTab === 'fluency' && <FluencyStudioView />}
            {activeTab === 'output' && <OutputWorkshopView />}
            {activeTab === 'settings' && <SettingsView />}
          </>
        )}
      </main>

      {/* Mobile Bottom Navigation (390px safe, zero horizontal overflow) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-800 bg-slate-950/95 px-1 py-1.5 backdrop-blur-md md:hidden"
        aria-label="Navegación móvil"
      >
        <div className="grid grid-cols-6 gap-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center rounded-lg py-1.5 text-[10px] font-medium transition ${
                  active ? 'bg-sky-500/15 text-sky-300' : 'text-slate-400'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="mt-0.5 truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
