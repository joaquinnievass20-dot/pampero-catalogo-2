import React, { useState, useEffect, useMemo } from 'react';
import { AuditLogEntry } from '../../types';
import {
  subscribeToAuditLogs,
  subscribeToOnlinePresence,
} from '../../services/firebase';
import {
  OnlinePresenceCategory,
  OnlinePresenceRecord,
  filterActiveOnlinePresence,
  formatPresenceRelativeTime,
  summarizeOnlinePresenceByCategory,
} from '../../utils/onlinePresenceHelpers';
import { 
  ShieldCheck, 
  Search, 
  Clock, 
  User, 
  Download,
  Users,
  Monitor,
  Smartphone,
  Building2,
  Radio,
} from 'lucide-react';

export const AdminAuditLogsTab: React.FC = () => {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [rawPresence, setRawPresence] = useState<OnlinePresenceRecord[]>([]);
  const [presenceCategoryFilter, setPresenceCategoryFilter] = useState<'all' | OnlinePresenceCategory>('all');
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedModule, setSelectedModule] = useState('todos');
  const [selectedAction, setSelectedAction] = useState('todas');
  const [selectedDateFilter, setSelectedDateFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setIsLoading(true);
    const unsub = subscribeToAuditLogs((fetched) => {
      setLogs(fetched);
      setIsLoading(false);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const unsub = subscribeToOnlinePresence((records) => {
      setRawPresence(records);
      setNowTick(Date.now());
    });
    const timer = window.setInterval(() => setNowTick(Date.now()), 15_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  const activeOnlineUsers = useMemo(
    () => filterActiveOnlinePresence(rawPresence, nowTick),
    [rawPresence, nowTick]
  );

  const presenceCounts = useMemo(
    () => summarizeOnlinePresenceByCategory(activeOnlineUsers),
    [activeOnlineUsers]
  );

  const filteredOnlineUsers = useMemo(() => {
    if (presenceCategoryFilter === 'all') return activeOnlineUsers;
    return activeOnlineUsers.filter((u) => u.category === presenceCategoryFilter);
  }, [activeOnlineUsers, presenceCategoryFilter]);

  const getPresenceBadgeStyle = (category: OnlinePresenceCategory) => {
    switch (category) {
      case 'admin':
        return 'bg-[#18231C] text-[#FDB813] border-[#18231C]';
      case 'encargado':
        return 'bg-amber-100 text-amber-900 border-amber-300';
      case 'sucursal':
        return 'bg-indigo-100 text-indigo-900 border-indigo-300';
      default:
        return 'bg-sky-100 text-sky-900 border-sky-300';
    }
  };

  const formatDateTime = (isoDate: string) => {
    if (!isoDate) return '-';
    try {
      const d = new Date(isoDate);
      if (isNaN(d.getTime())) return isoDate;
      const day = String(d.getDate()).padStart(2, '0');
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const year = d.getFullYear();
      const hours = String(d.getHours()).padStart(2, '0');
      const mins = String(d.getMinutes()).padStart(2, '0');
      const secs = String(d.getSeconds()).padStart(2, '0');
      return `${day}/${month}/${year} ${hours}:${mins}:${secs}`;
    } catch {
      return isoDate;
    }
  };

  const filteredLogs = useMemo(() => {
    const now = new Date().getTime();
    const oneDay = 24 * 60 * 60 * 1000;

    return logs.filter((log) => {
      // 1. Text Search
      const s = searchTerm.toLowerCase().trim();
      if (s) {
        const inUser = (log.userName || '').toLowerCase().includes(s) || (log.userEmail || '').toLowerCase().includes(s);
        const inDetails = (log.details || '').toLowerCase().includes(s);
        const inModule = (log.module || '').toLowerCase().includes(s);
        const inAction = (log.action || '').toLowerCase().includes(s);
        if (!inUser && !inDetails && !inModule && !inAction) return false;
      }

      // 2. Module Filter
      if (selectedModule !== 'todos' && log.module !== selectedModule) {
        return false;
      }

      // 3. Action Filter
      if (selectedAction !== 'todas' && log.action !== selectedAction) {
        return false;
      }

      // 4. Date Filter
      if (selectedDateFilter !== 'all' && log.timestamp) {
        const logTime = new Date(log.timestamp).getTime();
        if (selectedDateFilter === 'today') {
          const isToday = new Date(log.timestamp).toDateString() === new Date().toDateString();
          if (!isToday) return false;
        } else if (selectedDateFilter === '7days') {
          if (now - logTime > 7 * oneDay) return false;
        } else if (selectedDateFilter === '30days') {
          if (now - logTime > 30 * oneDay) return false;
        }
      }

      return true;
    });
  }, [logs, searchTerm, selectedModule, selectedAction, selectedDateFilter]);

  const uniqueModules = useMemo(() => {
    const set = new Set<string>();
    logs.forEach((l) => { if (l.module) set.add(l.module); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [logs]);

  const uniqueActions = useMemo(() => {
    const set = new Set<string>();
    logs.forEach((l) => { if (l.action) set.add(l.action); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [logs]);

  const getActionBadgeStyle = (action: string) => {
    const act = (action || '').toLowerCase();
    if (act.includes('crear') || act.includes('nuevo') || act.includes('cargar') || act.includes('registrar')) {
      return 'bg-emerald-50 text-emerald-800 border-emerald-300';
    }
    if (act.includes('eliminar') || act.includes('borrar')) {
      return 'bg-red-50 text-red-800 border-red-300';
    }
    if (act.includes('pdf') || act.includes('subir') || act.includes('archivo') || act.includes('masiv')) {
      return 'bg-purple-50 text-purple-800 border-purple-300';
    }
    if (act.includes('estado') || act.includes('fase') || act.includes('aprob') || act.includes('cobro') || act.includes('liquid')) {
      return 'bg-amber-50 text-amber-800 border-amber-300';
    }
    return 'bg-blue-50 text-blue-800 border-blue-300';
  };

  const getModuleBadgeStyle = (mod: string) => {
    const m = (mod || '').toLowerCase();
    if (m.includes('venta')) return 'bg-emerald-100 text-emerald-900 border-emerald-300';
    if (m.includes('crm') || m.includes('pedido') || m.includes('tarea') || m.includes('gestión')) return 'bg-amber-100 text-amber-900 border-amber-300';
    if (m.includes('usuario') || m.includes('perfil') || m.includes('panel') || m.includes('control') || m.includes('ayuda')) return 'bg-indigo-100 text-indigo-900 border-indigo-300';
    if (m.includes('rrhh') || m.includes('legajo') || m.includes('asistencia')) return 'bg-purple-100 text-purple-900 border-purple-300';
    if (m.includes('catálogo') || m.includes('producto')) return 'bg-teal-100 text-teal-900 border-teal-300';
    if (m.includes('precio') || m.includes('costo') || m.includes('cotiz') || m.includes('caja')) return 'bg-cyan-100 text-cyan-900 border-cyan-300';
    if (m.includes('contacto')) return 'bg-sky-100 text-sky-900 border-sky-300';
    return 'bg-neutral-100 text-neutral-800 border-neutral-300';
  };

  const handleExportCsv = () => {
    if (filteredLogs.length === 0) return;
    const headers = ['ID', 'Fecha y Hora', 'Usuario', 'Email', 'Rol', 'Módulo', 'Acción', 'Detalle'];
    const rows = filteredLogs.map((l) => [
      l.id,
      formatDateTime(l.timestamp),
      `"${(l.userName || '').replace(/"/g, '""')}"`,
      `"${(l.userEmail || '').replace(/"/g, '""')}"`,
      l.userRole || 'admin',
      `"${(l.module || '').replace(/"/g, '""')}"`,
      `"${(l.action || '').replace(/"/g, '""')}"`,
      `"${(l.details || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `auditoria_pampero_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="bg-white p-5 rounded-xs border border-[#DCD4C9] shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-[#18231C] text-[#F5F2EC] rounded-xs shrink-0 mt-0.5">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-base text-[#18231C] uppercase tracking-wider">
                Registro de Auditoría y Usuarios en Línea
              </h3>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-xs font-bold uppercase">
                Exclusivo Administrador
              </span>
            </div>
            <p className="text-xs text-[#6F6860] mt-0.5 leading-relaxed">
              Trazabilidad automática en todos los módulos (Ventas, Costos, Gestión/CRM, Precios, RRHH, Contactos y Panel) junto al monitor en vivo de sesiones conectadas.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3 py-2 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Exportar registros filtrados a CSV"
          >
            <Download className="w-3.5 h-3.5 text-[#18231C]" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {/* Live Online Users Panel */}
      <div
        className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden"
        data-testid="audit-online-users-panel"
      >
        <div className="px-4 py-3 bg-[#18231C] text-[#F5F2EC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
            </span>
            <Radio className="w-4 h-4 text-[#FDB813] shrink-0" />
            <h4 className="font-display font-bold text-xs sm:text-sm uppercase tracking-wider">
              Usuarios Conectados en Línea
            </h4>
            <span className="px-2 py-0.5 rounded-xs bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-black">
              {presenceCounts.total} {presenceCounts.total === 1 ? 'activo' : 'activos'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'all' as const, label: 'Todos', count: presenceCounts.total },
                { id: 'admin' as const, label: 'Admins', count: presenceCounts.admin },
                { id: 'encargado' as const, label: 'Encargados', count: presenceCounts.encargado },
                { id: 'sucursal' as const, label: 'Sucursales', count: presenceCounts.sucursal },
                { id: 'colaborador' as const, label: 'Colaboradores', count: presenceCounts.colaborador },
              ]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setPresenceCategoryFilter(tab.id)}
                className={`px-2.5 py-1 rounded-xs text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer flex items-center gap-1.5 ${
                  presenceCategoryFilter === tab.id
                    ? 'bg-[#FDB813] text-[#18231C]'
                    : 'bg-white/10 text-[#F5F2EC]/80 hover:bg-white/20'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1 rounded-xs text-[9px] font-black ${
                    presenceCategoryFilter === tab.id
                      ? 'bg-[#18231C]/15 text-[#18231C]'
                      : 'bg-black/25 text-white'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 bg-[#FAF8F5]">
          {filteredOnlineUsers.length === 0 ? (
            <div className="py-5 text-center text-xs text-[#6F6860] flex flex-col items-center gap-1.5">
              <Users className="w-5 h-5 text-[#A59D92]" />
              <span>No hay usuarios conectados en esta categoría en este momento.</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredOnlineUsers.map((u) => (
                <div
                  key={u.sessionId}
                  className="bg-white border border-[#DCD4C9] rounded-xs p-3 flex flex-col justify-between gap-2 shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
                        <p className="text-xs font-bold text-[#18231C] truncate">
                          {u.userName}
                        </p>
                      </div>
                      <p className="text-[10px] text-[#6F6860] truncate mt-0.5">
                        {u.userEmail || 'Sesión interna'}
                      </p>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded-xs border text-[9px] font-black uppercase tracking-wider shrink-0 ${getPresenceBadgeStyle(u.category)}`}
                    >
                      {u.roleLabel}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#ECE5DC] text-[10px]">
                    <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                      <span className="px-1.5 py-0.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs font-bold text-[#18231C] truncate max-w-[150px]">
                        {u.activeViewLabel}
                      </span>
                      {u.branch && (
                        <span className="inline-flex items-center gap-0.5 text-[#6F6860] truncate max-w-[120px]">
                          <Building2 className="w-3 h-3 shrink-0" />
                          <span className="truncate">{u.branch}</span>
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 text-emerald-700 font-bold shrink-0">
                      {u.deviceType === 'mobile' ? (
                        <Smartphone className="w-3 h-3 text-[#8C827A]" />
                      ) : (
                        <Monitor className="w-3 h-3 text-[#8C827A]" />
                      )}
                      <span>{formatPresenceRelativeTime(u.lastSeenMs, nowTick)}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Metrics Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
          <span className="text-[10px] uppercase font-bold text-[#6F6860]">Eventos Registrados</span>
          <div className="text-2xl font-bold font-display text-[#18231C] mt-1">{logs.length}</div>
        </div>
        <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
          <span className="text-[10px] uppercase font-bold text-[#6F6860]">Eventos Filtrados</span>
          <div className="text-2xl font-bold font-display text-[#B9522F] mt-1">{filteredLogs.length}</div>
        </div>
        <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
          <span className="text-[10px] uppercase font-bold text-[#6F6860]">Módulos Auditados</span>
          <div className="text-2xl font-bold font-display text-indigo-700 mt-1">{uniqueModules.length || 1}</div>
        </div>
        <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs">
          <span className="text-[10px] uppercase font-bold text-[#6F6860]">Conectados Ahora</span>
          <div className="flex items-center gap-1.5 text-sm font-bold text-emerald-700 mt-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <span>{presenceCounts.total} en línea</span>
          </div>
        </div>
      </div>

      {/* Dynamic Filters & Search */}
      <div className="bg-white p-4 rounded-xs border border-[#DCD4C9] shadow-2xs space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {/* Search */}
          <div className="md:col-span-2 relative">
            <Search className="w-4 h-4 text-[#8C827A] absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Buscar por usuario, acción, detalle o módulo..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none focus:border-[#FDB813] font-medium"
            />
          </div>

          {/* Module Select */}
          <div>
            <select
              value={selectedModule}
              onChange={(e) => setSelectedModule(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none font-bold text-[#18231C]"
            >
              <option value="todos">Todos los Módulos</option>
              {uniqueModules.map((m) => (
                <option key={m} value={m}>Módulo: {m}</option>
              ))}
            </select>
          </div>

          {/* Action Select */}
          <div>
            <select
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs outline-none font-bold text-[#18231C]"
            >
              <option value="todas">Todas las Acciones</option>
              {uniqueActions.map((a) => (
                <option key={a} value={a}>Acción: {a}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Date Filter Badges */}
        <div className="flex items-center gap-2 pt-2 border-t border-[#ECE5DC] overflow-x-auto">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[#6F6860] shrink-0">
            Período:
          </span>
          {[
            { id: 'all' as const, label: 'Todo el historial' },
            { id: 'today' as const, label: 'Hoy' },
            { id: '7days' as const, label: 'Últimos 7 días' },
            { id: '30days' as const, label: 'Últimos 30 días' },
          ].map((df) => (
            <button
              key={df.id}
              type="button"
              onClick={() => setSelectedDateFilter(df.id)}
              className={`px-2.5 py-1 text-xs rounded-xs font-bold transition-colors cursor-pointer ${
                selectedDateFilter === df.id
                  ? 'bg-[#18231C] text-white'
                  : 'bg-[#FAF8F5] text-[#6F6860] hover:bg-[#ECE5DC] border border-[#DCD4C9]'
              }`}
            >
              {df.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dynamic Audit Table */}
      <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#FAF8F5] text-[#18231C] uppercase font-bold tracking-wider border-b border-[#DCD4C9]">
              <tr>
                <th className="p-3 whitespace-nowrap">Fecha y Hora</th>
                <th className="p-3 whitespace-nowrap">Usuario / Rol</th>
                <th className="p-3 whitespace-nowrap">Módulo</th>
                <th className="p-3 whitespace-nowrap">Acción</th>
                <th className="p-3">Detalle del Movimiento</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCD4C9]">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-10 text-center text-[#6F6860]">
                    {isLoading
                      ? 'Cargando registros de auditoría...'
                      : 'No se encontraron eventos registrados con los filtros seleccionados.'}
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-[#FAF8F5]/80 transition-colors">
                    <td className="p-3 whitespace-nowrap font-mono text-[11px] text-[#4A453F]">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3 h-3 text-[#8C827A]" />
                        <span>{formatDateTime(log.timestamp)}</span>
                      </div>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="font-bold text-[#18231C] flex items-center gap-1.5">
                        <User className="w-3.5 h-3.5 text-[#8C827A]" />
                        <span>{log.userName || log.userEmail?.split('@')[0] || 'Usuario'}</span>
                      </div>
                      <div className="text-[10px] text-[#6F6860] flex items-center gap-1 mt-0.5">
                        <span>{log.userEmail || '-'}</span>
                        <span className="px-1 py-0.2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs uppercase text-[9px] font-bold">
                          {log.userRole || 'admin'}
                        </span>
                      </div>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-xs border text-[11px] font-bold uppercase ${getModuleBadgeStyle(log.module)}`}>
                        {log.module}
                      </span>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span className={`px-2 py-0.5 rounded-xs border text-[11px] font-black uppercase ${getActionBadgeStyle(log.action)}`}>
                        {log.action}
                      </span>
                    </td>
                    <td className="p-3 text-[#18231C] font-medium leading-relaxed">
                      {log.details}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
