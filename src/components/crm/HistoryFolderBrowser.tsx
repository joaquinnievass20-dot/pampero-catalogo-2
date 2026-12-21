import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Ban,
  Building2,
  Calendar,
  ChevronRight,
  Folder,
  FolderOpen,
  LayoutGrid,
  List,
  Tag,
} from 'lucide-react';
import { HistorySubFolder, HistoryTopFolder } from '../../utils/historyFolders';
import { formatCompactBranchLabel } from '../../utils/rrhhBranches';

export interface HistoryFolderBrowserProps<T> {
  testId?: string;
  title: string;
  subtitle: string;
  totalCount: number;
  itemLabelSingular: string;
  itemLabelPlural: string;
  topLevelKind: 'branch' | 'date';
  subLevelKind: 'tag' | 'branch';
  topLevelLabelPlural: string; // e.g. 'locales' | 'períodos'
  subLevelLabelPlural: string; // e.g. 'etiquetas' | 'locales'
  folders: HistoryTopFolder<T>[];
  allItems: T[];
  emptyMessage: string;
  showMoneySummary?: boolean;
  showUnitsSummary?: boolean;
  headerRight?: React.ReactNode;
  requestedTopFolder?: { key: string; nonce: number } | null;
  renderItems: (
    items: T[],
    context: {
      topFolder: HistoryTopFolder<T> | null;
      subFolder: HistorySubFolder<T> | null;
      viewMode: 'folders' | 'list';
    }
  ) => React.ReactNode;
}

function formatShortIsoDate(iso?: string): string {
  if (!iso) return '';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso).slice(0, 10);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function HistoryFolderBrowser<T>({
  testId = 'history-folder-browser',
  title,
  subtitle,
  totalCount,
  itemLabelSingular,
  itemLabelPlural,
  topLevelKind,
  subLevelKind,
  topLevelLabelPlural,
  subLevelLabelPlural,
  folders,
  allItems,
  emptyMessage,
  showMoneySummary = false,
  showUnitsSummary = false,
  headerRight,
  requestedTopFolder = null,
  renderItems,
}: HistoryFolderBrowserProps<T>) {
  const [viewMode, setViewMode] = useState<'folders' | 'list'>('folders');
  const [selectedTopKey, setSelectedTopKey] = useState<string | null>(null);
  const [selectedSubKey, setSelectedSubKey] = useState<string | null>(null);

  useEffect(() => {
    if (!requestedTopFolder?.key) return;
    setViewMode('folders');
    setSelectedTopKey(requestedTopFolder.key);
    setSelectedSubKey(null);
  }, [requestedTopFolder?.key, requestedTopFolder?.nonce]);

  const activeTopFolder = useMemo(
    () => (selectedTopKey ? folders.find((f) => f.key === selectedTopKey) || null : null),
    [folders, selectedTopKey]
  );

  const activeSubFolder = useMemo(
    () =>
      activeTopFolder && selectedSubKey
        ? activeTopFolder.subFolders.find((sf) => sf.key === selectedSubKey) || null
        : null,
    [activeTopFolder, selectedSubKey]
  );

  // Gracefully step back up if active filters removed the currently open folder
  useEffect(() => {
    if (selectedTopKey && !activeTopFolder) {
      setSelectedTopKey(null);
      setSelectedSubKey(null);
    } else if (selectedSubKey && activeTopFolder && !activeSubFolder) {
      setSelectedSubKey(null);
    }
  }, [selectedTopKey, activeTopFolder, selectedSubKey, activeSubFolder]);

  const formatCount = (n: number) => `${n} ${n === 1 ? itemLabelSingular : itemLabelPlural}`;

  const renderTopIcon = (folder?: HistoryTopFolder<T> | null, open = false) => {
    if (folder?.tone === 'rejected') {
      return <Ban className="w-5 h-5 text-red-600" />;
    }
    if (topLevelKind === 'date') {
      return open ? (
        <FolderOpen className="w-5 h-5 text-[#B9522F]" />
      ) : (
        <Calendar className="w-5 h-5 text-[#B9522F]" />
      );
    }
    return open ? (
      <FolderOpen className="w-5 h-5 text-[#B9522F]" />
    ) : (
      <Building2 className="w-5 h-5 text-[#18231C]" />
    );
  };

  const renderSubIcon = (sf: HistorySubFolder<T>) => {
    if (subLevelKind === 'tag') {
      return (
        <div
          className="w-8 h-8 rounded-xs border border-[#DCD4C9] flex items-center justify-center shrink-0"
          style={{ backgroundColor: sf.color ? `${sf.color}18` : '#FAF8F5' }}
        >
          <Tag className="w-4 h-4" style={{ color: sf.color || '#18231C' }} />
        </div>
      );
    }
    return (
      <div className="w-8 h-8 rounded-xs bg-[#FAF8F5] border border-[#DCD4C9] flex items-center justify-center shrink-0">
        <Building2 className="w-4 h-4 text-[#18231C]" />
      </div>
    );
  };

  const handleGoBack = () => {
    if (selectedSubKey) {
      setSelectedSubKey(null);
    } else if (selectedTopKey) {
      setSelectedTopKey(null);
    }
  };

  return (
    <div
      data-testid={testId}
      className="bg-white border border-[#DCD4C9] rounded-xs shadow-2xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-4 py-3 border-b border-[#DCD4C9] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
            <Archive className="w-4 h-4 text-[#B9522F]" />
            <span>
              {title} ({totalCount})
            </span>
          </h4>
          <p className="text-[11px] text-[#6F6860] mt-0.5">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {headerRight}
          <div className="inline-flex items-center rounded-xs border border-[#DCD4C9] bg-white p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('folders')}
              className={`px-2.5 py-1 rounded-xs text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                viewMode === 'folders'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
              title="Explorar organizado en carpetas"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Carpetas</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`px-2.5 py-1 rounded-xs text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-[#18231C] text-[#FDB813]'
                  : 'text-[#6F6860] hover:text-[#18231C]'
              }`}
              title="Ver listado completo sin agrupar"
            >
              <List className="w-3.5 h-3.5" />
              <span>Ver todo</span>
            </button>
          </div>
        </div>
      </div>

      {/* Empty state */}
      {totalCount === 0 && folders.length === 0 ? (
        <div className="p-10 text-center text-xs text-[#6F6860]">{emptyMessage}</div>
      ) : viewMode === 'list' ? (
        totalCount === 0 ? (
          <div className="p-10 text-center text-xs text-[#6F6860]">{emptyMessage}</div>
        ) : (
          <div>{renderItems(allItems, { topFolder: null, subFolder: null, viewMode: 'list' })}</div>
        )
      ) : (
        <div>
          {/* Folder Breadcrumb Bar */}
          <div
            data-testid={`${testId}-breadcrumb`}
            className="px-4 py-2.5 border-b border-[#ECE5DC] bg-white flex flex-wrap items-center justify-between gap-2"
          >
            <div className="flex items-center gap-1.5 flex-wrap text-xs">
              {(activeTopFolder || activeSubFolder) && (
                <button
                  type="button"
                  onClick={handleGoBack}
                  className="mr-1 px-2 py-1 rounded-xs bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Volver</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedTopKey(null);
                  setSelectedSubKey(null);
                }}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs transition-colors cursor-pointer ${
                  !activeTopFolder
                    ? 'font-black text-[#18231C]'
                    : 'font-semibold text-[#6F6860] hover:text-[#18231C] hover:bg-[#FAF8F5]'
                }`}
              >
                <Folder className="w-3.5 h-3.5 text-[#B9522F]" />
                <span>
                  Carpetas por {topLevelKind === 'date' ? 'Fecha' : 'Local'} ({folders.length})
                </span>
              </button>

              {activeTopFolder && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#A59D94]" />
                  <button
                    type="button"
                    onClick={() => setSelectedSubKey(null)}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs transition-colors cursor-pointer ${
                      !activeSubFolder
                        ? 'font-black text-[#18231C]'
                        : 'font-semibold text-[#6F6860] hover:text-[#18231C] hover:bg-[#FAF8F5]'
                    }`}
                  >
                    <span>{activeTopFolder.label}</span>
                    <span className="text-[10px] font-mono text-[#6F6860]">
                      ({activeTopFolder.subFolders.length} {subLevelLabelPlural})
                    </span>
                  </button>
                </>
              )}

              {activeSubFolder && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 text-[#A59D94]" />
                  <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-xs bg-[#18231C] text-[#FDB813] font-bold text-[11px]">
                    {subLevelKind === 'tag' && activeSubFolder.color && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0 border border-white/40"
                        style={{ backgroundColor: activeSubFolder.color }}
                      />
                    )}
                    <span>{activeSubFolder.label}</span>
                    <span className="font-mono text-white/90">({activeSubFolder.count})</span>
                  </span>
                </>
              )}
            </div>

            <div className="text-[10px] font-bold uppercase tracking-wider text-[#8C827A]">
              {!activeTopFolder
                ? `${folders.length} ${topLevelLabelPlural}`
                : !activeSubFolder
                  ? `${activeTopFolder.subFolders.length} ${subLevelLabelPlural} · ${formatCount(activeTopFolder.count)}`
                  : formatCount(activeSubFolder.count)}
            </div>
          </div>

          {/* LEVEL 1: Top-Level Folders (Locales OR Fechas + Rechazados) */}
          {!activeTopFolder && (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 bg-[#FAF8F5]/40">
              {folders.map((folder) => {
                const isRejectedFolder = folder.tone === 'rejected';
                return (
                  <button
                    key={folder.key}
                    type="button"
                    data-testid={isRejectedFolder ? `${testId}-rejected-folder` : `${testId}-top-folder`}
                    onClick={() => {
                      setSelectedTopKey(folder.key);
                      setSelectedSubKey(null);
                    }}
                    className={`text-left rounded-xs p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between gap-2.5 border ${
                      isRejectedFolder
                        ? 'bg-red-50/60 hover:bg-red-50 border-red-200 hover:border-red-500'
                        : 'bg-white hover:bg-[#FAF8F5] border-[#DCD4C9] hover:border-[#18231C]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xs border flex items-center justify-center shrink-0 ${
                            isRejectedFolder
                              ? 'bg-red-100/80 border-red-200'
                              : 'bg-[#FAF8F5] group-hover:bg-[#18231C]/5 border-[#DCD4C9]'
                          }`}
                        >
                          {renderTopIcon(folder, false)}
                        </div>
                        <div className="min-w-0">
                          <div
                            className={`font-bold text-xs leading-snug truncate ${
                              isRejectedFolder ? 'text-red-900' : 'text-[#18231C]'
                            }`}
                          >
                            {folder.label}
                          </div>
                          <div className={`text-[10px] mt-0.5 ${isRejectedFolder ? 'text-red-700/80' : 'text-[#6F6860]'}`}>
                            {folder.count === 0
                              ? isRejectedFolder
                                ? 'Carpeta de rechazados'
                                : 'Sin registros'
                              : `${folder.subFolders.length} ${
                                  folder.subFolders.length === 1
                                    ? subLevelKind === 'tag'
                                      ? 'etiqueta'
                                      : 'local'
                                    : subLevelLabelPlural
                                }`}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-xs text-[10px] font-mono font-bold tabular-nums shrink-0 ${
                          isRejectedFolder
                            ? folder.count > 0
                              ? 'bg-red-700 text-white'
                              : 'bg-red-100 text-red-700 border border-red-200'
                            : 'bg-[#18231C] text-[#FDB813]'
                        }`}
                      >
                        {folder.count}
                      </span>
                    </div>

                    {(showMoneySummary || showUnitsSummary) && (
                      <div
                        className={`flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums pt-1.5 border-t ${
                          isRejectedFolder ? 'border-red-200/70' : 'border-[#ECE5DC]'
                        }`}
                      >
                        {showUnitsSummary && (
                          <span className={isRejectedFolder ? 'text-red-900/80 font-semibold' : 'text-[#4A453F] font-semibold'}>
                            {(folder.totalUnits || 0).toLocaleString('es-AR')} u.
                          </span>
                        )}
                        {showMoneySummary && (
                          <span className={isRejectedFolder ? 'font-bold text-red-900' : 'font-bold text-[#18231C]'}>
                            $ {(folder.totalAmount || 0).toLocaleString('es-AR')}
                          </span>
                        )}
                      </div>
                    )}

                    {/* Preview of Subfolders inside */}
                    <div
                      className={`flex flex-wrap gap-1 pt-1 border-t ${
                        isRejectedFolder ? 'border-red-200/70' : 'border-[#ECE5DC]/80'
                      }`}
                    >
                      {folder.subFolders.length === 0 ? (
                        <span className="text-[10px] text-red-700/70 italic">
                          {isRejectedFolder ? 'Sin rechazados por ahora' : 'Vacía'}
                        </span>
                      ) : (
                        <>
                          {folder.subFolders.slice(0, 3).map((sf) => (
                            <span
                              key={sf.key}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs border text-[10px] font-semibold max-w-full truncate ${
                                isRejectedFolder
                                  ? 'bg-white border-red-200 text-red-900'
                                  : 'bg-[#FAF8F5] border-[#DCD4C9] text-[#4A453F]'
                              }`}
                            >
                              {subLevelKind === 'tag' && sf.color && (
                                <span
                                  className="w-1.5 h-1.5 rounded-full shrink-0"
                                  style={{ backgroundColor: sf.color }}
                                />
                              )}
                              <span className="truncate">
                                {subLevelKind === 'branch' ? formatCompactBranchLabel(sf.label) : sf.label}
                              </span>
                              <span className={`font-mono ${isRejectedFolder ? 'text-red-700' : 'text-[#6F6860]'}`}>
                                ({sf.count})
                              </span>
                            </span>
                          ))}
                          {folder.subFolders.length > 3 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold text-[#8C827A]">
                              +{folder.subFolders.length - 3} más
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* LEVEL 2: Sub-Folders inside selected Top Folder (Etiquetas OR Locales) */}
          {activeTopFolder && !activeSubFolder && (
            activeTopFolder.subFolders.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-red-50 border border-red-200 text-red-600">
                  <Ban className="w-5 h-5" />
                </div>
                <p className="text-xs font-semibold text-[#18231C]">
                  {activeTopFolder.emptySubMessage || 'No hay registros en esta carpeta todavía.'}
                </p>
              </div>
            ) : (
            <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 bg-[#FAF8F5]/40">
              {activeTopFolder.subFolders.map((sf) => (
                <button
                  key={sf.key}
                  type="button"
                  data-testid={`${testId}-sub-folder`}
                  onClick={() => setSelectedSubKey(sf.key)}
                  className="text-left bg-white hover:bg-[#FAF8F5] border border-[#DCD4C9] hover:border-[#18231C] rounded-xs p-3.5 shadow-2xs hover:shadow-sm transition-all cursor-pointer group flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {renderSubIcon(sf)}
                      <div className="min-w-0">
                        <div className="font-bold text-xs text-[#18231C] leading-snug truncate">
                          {sf.label}
                        </div>
                        <div className="text-[10px] text-[#6F6860] mt-0.5">
                          {formatCount(sf.count)}
                        </div>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#A59D94] group-hover:text-[#18231C] shrink-0 mt-1" />
                  </div>

                  {(showMoneySummary || showUnitsSummary || sf.latestDateIso) && (
                    <div className="flex items-center justify-between gap-2 text-[10px] pt-2 border-t border-[#ECE5DC] text-[#6F6860]">
                      {showUnitsSummary && (
                        <span className="font-mono font-semibold text-[#4A453F] tabular-nums">
                          {(sf.totalUnits || 0).toLocaleString('es-AR')} u.
                        </span>
                      )}
                      {showMoneySummary && (
                        <span className="font-mono font-bold text-[#18231C] tabular-nums">
                          $ {(sf.totalAmount || 0).toLocaleString('es-AR')}
                        </span>
                      )}
                      {!showMoneySummary && sf.latestDateIso && (
                        <span className="font-mono">
                          Últ.: {formatShortIsoDate(sf.latestDateIso)}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              ))}
            </div>
            )
          )}

          {/* LEVEL 3: Items inside the opened Sub-Folder */}
          {activeTopFolder && activeSubFolder && (
            <div>
              {renderItems(activeSubFolder.items, {
                topFolder: activeTopFolder,
                subFolder: activeSubFolder,
                viewMode: 'folders',
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
