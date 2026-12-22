import React, { useState, useRef, useEffect } from 'react';
import { UserSession, ThemeConfig } from '../types';
import { subscribeToCRMOrders } from '../services/firebase';
import { hasAdminPanelAccess, hasCRMAccess, hasRRHHAccess, hasCostsAccess, hasFinanceAccess, hasAccountingAccess, hasSalesAccess } from '../utils/permissions';
import { 
  ShoppingBag, 
  User as UserIcon, 
  Settings, 
  LogOut, 
  ChevronDown, 
  ShieldCheck, 
  Building2, 
  Compass,
  LayoutDashboard,
  Sparkles,
  Shirt,
  Package,
  Clock,
  Wallet,
  MessageSquare,
  TrendingUp,
  Landmark,
  BookOpen,
} from 'lucide-react';

interface UserNavMenuProps {
  userSession: UserSession | null;
  cartCount: number;
  onOpenCart: () => void;
  onOpenAuth: () => void;
  onLogout: () => void;
  onOpenAdmin?: () => void;
  onOpenCRM?: () => void;
  onOpenRRHH?: () => void;
  onOpenCosts?: () => void;
  onOpenFinance?: () => void;
  onOpenAccounting?: () => void;
  onOpenSales?: () => void;
  onOpenHub?: () => void;
  onOpenUniformSimulator?: () => void;
  onOpenSizingPortal?: () => void;
  onOpenProfile?: () => void;
  onOpenOrderTracking?: () => void;
  onOpenCatalog?: () => void;
  theme?: ThemeConfig;
  isDarkHeader?: boolean;
  squareTrigger?: boolean;
  unreadChatCount?: number;
  onOpenChat?: () => void;
}

export const UserNavMenu: React.FC<UserNavMenuProps> = ({
  userSession,
  cartCount,
  onOpenCart,
  onOpenAuth,
  onLogout,
  onOpenAdmin,
  onOpenCRM,
  onOpenRRHH,
  onOpenCosts,
  onOpenFinance,
  onOpenAccounting,
  onOpenSales,
  onOpenHub,
  onOpenUniformSimulator,
  onOpenSizingPortal,
  onOpenProfile,
  onOpenOrderTracking,
  onOpenCatalog,
  theme,
  isDarkHeader = false,
  squareTrigger = false,
  unreadChatCount = 0,
  onOpenChat,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [pendingQuotesCount, setPendingQuotesCount] = useState(0);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const hoverTimeoutRef = useRef<any>(null);

  const accent = theme?.accentColor || '#FDB813';
  const primaryBg = theme?.primaryColor || '#18231C';

  useEffect(() => {
    if (userSession?.role === 'admin' || userSession?.role === 'employee') {
      const unsub = subscribeToCRMOrders((orders) => {
        const count = orders.filter((o) => (o.columnId || o.status) === 'cotizacion').length;
        setPendingQuotesCount(count);
      });
      return () => unsub();
    }
  }, [userSession?.role]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    };

    if (dropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [dropdownOpen]);

  const getDisplayName = () => {
    if (!userSession) return '';
    if (userSession.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com') return 'Joaquín Nievas';
    if (userSession.clientData?.fullName) {
      return userSession.clientData.fullName.replace(/^Administrador Maestro\s+/i, '').trim() || 'Joaquín Nievas';
    }
    if (userSession.clientData?.companyName) return userSession.clientData.companyName;
    if (userSession.email) return userSession.email.split('@')[0];
    return 'Mi Cuenta';
  };

  const getInitial = () => {
    const name = getDisplayName();
    return name ? name.charAt(0).toUpperCase() : 'U';
  };

  const getRoleLabel = () => {
    if (!userSession) return '';
    if (userSession.role === 'admin') return 'Administrador';
    if (userSession.role === 'employee') {
      return userSession.sellerRole === 'encargado'
        ? 'Personal · Encargado (Todos Locales)'
        : 'Personal Pampero';
    }
    if (userSession.clientType === 'empresa') return 'Cuenta Corporativa';
    return 'Cliente Registrado';
  };

  return (
    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
      
      {/* 1. Mi Pedido Button - EXCLUSIVO PARA CLIENTES Y VISITANTES (Oculto para personal porque es el carrito que arma el cliente) */}
      {(!userSession || userSession.role === 'client') && (
        <button
          id="btn-nav-cart-quote"
          type="button"
          onClick={onOpenCart}
          style={{
            backgroundColor: cartCount > 0 ? primaryBg : (isDarkHeader ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF'),
            borderColor: cartCount > 0 ? accent : (isDarkHeader ? 'rgba(255, 255, 255, 0.2)' : '#DCD4C9'),
            color: cartCount > 0 || isDarkHeader ? '#F5F2EC' : '#18231C',
          }}
          className="relative px-3 sm:px-3.5 py-2 rounded-xs border text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-2xs transition-all hover:brightness-105 shrink-0 cursor-pointer select-none"
          title="Ver Mi Pedido"
          aria-label="Abrir Mi Pedido"
        >
          <ShoppingBag 
            className="w-4 h-4 shrink-0" 
            style={{ color: cartCount > 0 ? accent : (isDarkHeader ? '#F5F2EC' : '#18231C') }} 
          />
          <span className="hidden sm:inline font-sans text-xs">
            {theme?.siteTexts?.quoteButtonText || 'Mi Pedido'}
          </span>
          <span 
            style={{
              backgroundColor: cartCount > 0 ? accent : (isDarkHeader ? 'rgba(255, 255, 255, 0.2)' : '#EAE6DF'),
              color: cartCount > 0 ? '#18231C' : (isDarkHeader ? '#F5F2EC' : '#6F6860'),
            }}
            className="w-5 h-5 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 shadow-2xs"
          >
            {cartCount}
          </span>
        </button>
      )}

      {/* 2. Botón de acceso directo al Hub / Panel para Empleados y Admin */}
      {(userSession?.role === 'admin' || userSession?.role === 'employee') && (onOpenHub || (hasAdminPanelAccess(userSession) && onOpenAdmin)) && (
        <button
          id="btn-nav-panel-hub"
          type="button"
          onClick={() => {
            if (onOpenHub) onOpenHub();
            else if (hasAdminPanelAccess(userSession) && onOpenAdmin) onOpenAdmin();
          }}
          style={{
            backgroundColor: theme?.hubAccentColor || theme?.accentColor || '#FDB813',
            color: '#18231C',
            borderColor: theme?.hubBorderColor || 'transparent',
          }}
          className="relative px-3 sm:px-3.5 py-2 rounded-xs border text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-2xs transition-all hover:brightness-110 shrink-0 cursor-pointer select-none"
          title={hasAdminPanelAccess(userSession) ? 'Acceder al Panel de Control / Hub' : 'Acceder al Hub de Trabajo'}
          aria-label={hasAdminPanelAccess(userSession) ? 'Abrir Panel de Control' : 'Abrir Hub de Trabajo'}
        >
          <Compass className="w-4 h-4 shrink-0 text-[#18231C]" />
          <span className="font-sans text-xs">
            {userSession.role === 'admin' ? 'Panel de Control' : 'Hub de Trabajo'}
          </span>
        </button>
      )}

      {/* 2B. Chat / Mensajes Directos (Staff y Clientes logueados) */}
      {userSession && onOpenChat && (
        <button
          id="btn-nav-chat-direct"
          type="button"
          onClick={onOpenChat}
          style={{
            backgroundColor: isDarkHeader ? 'rgba(255, 255, 255, 0.08)' : '#FFFFFF',
            borderColor: unreadChatCount > 0 ? '#DC2626' : (isDarkHeader ? 'rgba(255, 255, 255, 0.2)' : '#DCD4C9'),
            color: isDarkHeader ? '#F5F2EC' : '#18231C',
          }}
          className="relative px-2.5 sm:px-3 py-2 rounded-xs border text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-2xs transition-all hover:brightness-105 shrink-0 cursor-pointer select-none"
          title={theme?.siteTexts?.chatNavBtnText || 'Chat / Mensajes'}
          aria-label="Abrir Chat Interno"
        >
          <MessageSquare className="w-4 h-4 shrink-0" style={{ color: unreadChatCount > 0 ? '#DC2626' : accent }} />
          <span className="hidden md:inline font-sans text-xs">
            {theme?.siteTexts?.chatNavBtnText || 'Chat'}
          </span>
          {unreadChatCount > 0 && (
            <span className="px-1.5 py-0.2 rounded-full bg-red-600 text-white text-[10px] font-black leading-tight tabular-nums animate-pulse">
              {unreadChatCount}
            </span>
          )}
        </button>
      )}

      {/* 3. User Dropdown Menu or INGRESAR Button */}
      {userSession ? (
        <div 
          className="relative" 
          ref={dropdownRef}
          onMouseEnter={() => {
            if (hoverTimeoutRef.current) clearTimeout(hoverTimeoutRef.current);
            setDropdownOpen(true);
          }}
          onMouseLeave={() => {
            hoverTimeoutRef.current = setTimeout(() => {
              setDropdownOpen(false);
            }, 300);
          }}
        >
          <button
            type="button"
            id="btn-user-dropdown-toggle"
            onClick={(e) => {
              e.stopPropagation();
              setDropdownOpen((prev) => !prev);
            }}
            style={{
              backgroundColor: isDarkHeader ? 'rgba(255, 255, 255, 0.1)' : '#FFFFFF',
              borderColor: isDarkHeader ? 'rgba(255, 255, 255, 0.25)' : '#DCD4C9',
            }}
            className={`relative flex items-center justify-center rounded-xs border transition-all cursor-pointer select-none shadow-2xs ${
              squareTrigger
                ? 'w-9 h-9 sm:w-9 sm:h-9 p-0 aspect-square'
                : 'gap-2 p-1.5 sm:px-2.5 sm:py-1.5'
            } ${isDarkHeader ? 'hover:bg-white/20' : 'hover:bg-[#FAF8F5]'}`}
            title={`Cuenta: ${getDisplayName()} (${getRoleLabel()}) - Clic para ver opciones`}
            aria-expanded={dropdownOpen}
          >
            {unreadChatCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-black flex items-center justify-center border border-white shadow-xs">
                {unreadChatCount}
              </span>
            )}
            {/* Avatar Circle */}
            <div 
              style={{ backgroundColor: `${accent}22`, borderColor: `${accent}66` }}
              className="w-7 h-7 rounded-full border flex items-center justify-center text-xs font-black shrink-0 overflow-hidden relative"
            >
              {Boolean(userSession.avatarUrl && userSession.avatarUrl.trim()) ? (
                <img 
                  src={userSession.avatarUrl} 
                  alt={getDisplayName()} 
                  className="w-full h-full object-cover rounded-full" 
                  onError={(e) => { e.currentTarget.style.display = 'none'; }}
                />
              ) : (
                <span style={{ color: isDarkHeader ? '#FFFFFF' : primaryBg }}>{getInitial()}</span>
              )}
            </div>

            {/* Name + Chevron (visible on sm+ if not square) */}
            {!squareTrigger && (
              <div className="hidden sm:flex items-center gap-1.5 text-left max-w-[130px]">
                <span 
                  style={{ color: isDarkHeader ? '#F5F2EC' : '#18231C' }}
                  className="text-xs font-bold truncate leading-tight"
                >
                  {getDisplayName()}
                </span>
                <ChevronDown 
                  style={{ color: isDarkHeader ? '#DCD4C9' : '#6F6860' }}
                  className={`w-3.5 h-3.5 transition-transform duration-200 shrink-0 ${
                    dropdownOpen ? 'rotate-180' : ''
                  }`} 
                />
              </div>
            )}
          </button>

          {/* Clean Corporate Dropdown Menu (Con puente continuo sin separación) */}
          {dropdownOpen && (
            <div 
              className="absolute right-0 top-full pt-1.5 w-72 z-50 animate-fadeIn"
              onClick={(e) => e.stopPropagation()}
            >
              <div 
                className="bg-white border border-[#DCD4C9] shadow-2xl rounded-xs divide-y divide-[#DCD4C9]/60 overflow-hidden"
                style={{ borderTopColor: accent, borderTopWidth: '3px' }}
              >
                {/* Header with User Info */}
                <div className="p-3.5 bg-[#FAF8F5]">
                  <div className="flex items-center gap-2.5">
                    <div 
                      style={{ backgroundColor: primaryBg, color: accent }}
                      className="w-9 h-9 rounded-full flex items-center justify-center font-black text-sm shrink-0 shadow-2xs overflow-hidden"
                    >
                      {Boolean(userSession.avatarUrl && userSession.avatarUrl.trim()) ? (
                        <img 
                          src={userSession.avatarUrl} 
                          alt={getDisplayName()} 
                          className="w-full h-full object-cover rounded-full" 
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      ) : (
                        getInitial()
                      )}
                    </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-[#18231C] truncate">
                      {getDisplayName()}
                    </p>
                    <p className="text-[11px] text-[#6F6860] truncate">
                      {userSession.email}
                    </p>
                  </div>
                </div>
                <div className="mt-2.5 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-[#18231C] text-white text-[9px] font-extrabold uppercase tracking-wider">
                    {userSession.role === 'admin' ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-400" />
                    ) : userSession.clientType === 'empresa' ? (
                      <Building2 className="w-3 h-3 text-amber-400" />
                    ) : (
                      <UserIcon className="w-3 h-3 text-white" />
                    )}
                    {getRoleLabel()}
                  </span>
                </div>
              </div>

              {/* Menu Links */}
              <div className="p-1.5 space-y-0.5">
                {/* 1. STAFF ONLY (admin / employee): Hub de Trabajo Interno */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && onOpenHub && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenHub();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] bg-amber-50/80 hover:bg-amber-100 rounded-xs transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-2">
                      <Compass className="w-4 h-4 text-[#B9522F]" />
                      <span>Menú Principal de Trabajo</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-[#B9522F] text-white">
                      Hub
                    </span>
                  </button>
                )}

                {/* 2. STAFF AUTORIZADO: Panel de Control General (oculto si el empleado no tiene ventanas habilitadas) */}
                {hasAdminPanelAccess(userSession) && onOpenAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenAdmin();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-2">
                      <Settings className="w-4 h-4" style={{ color: accent }} />
                      <span>Panel de Control</span>
                    </div>
                    <span 
                      style={{ backgroundColor: `${accent}20`, color: primaryBg }}
                      className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs"
                    >
                      {userSession.role === 'admin' ? 'Admin' : 'Autorizado'}
                    </span>
                  </button>
                )}

                {/* 3. STAFF AUTORIZADO: Acceso Directo a CRM si disponible */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && hasCRMAccess(userSession) && onOpenCRM && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenCRM();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <LayoutDashboard className="w-4 h-4 text-[#B9522F]" />
                      <span>Gestión Pampero</span>
                    </div>
                    {pendingQuotesCount > 0 && (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-red-600 text-white">
                        +{pendingQuotesCount} NUEVOS
                      </span>
                    )}
                  </button>
                )}

                {/* 3B. STAFF AUTORIZADO: Acceso Directo a RRHH */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && hasRRHHAccess(userSession) && onOpenRRHH && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenRRHH();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-emerald-700" />
                      <span>RRHH · Fichaje</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Local
                    </span>
                  </button>
                )}

                {/* 3C. STAFF AUTORIZADO: Acceso Directo a Costos */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && hasCostsAccess(userSession) && onOpenCosts && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenCosts();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-[#18231C]" />
                      <span>Costos · Facturas y Gastos</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-[#FAF8F5] text-[#18231C] border border-[#DCD4C9]">
                      Costos
                    </span>
                  </button>
                )}

                {/* 3C2. STAFF AUTORIZADO: Acceso Directo a Finanzas */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && hasFinanceAccess(userSession) && onOpenFinance && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenFinance();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Landmark className="w-4 h-4 text-emerald-700" />
                      <span>Finanzas · Ctas. Ctes. y MP</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-emerald-50 text-emerald-800 border border-emerald-200">
                      Caja
                    </span>
                  </button>
                )}

                {/* 3C3. STAFF AUTORIZADO: Acceso Directo a Contabilidad */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && hasAccountingAccess(userSession) && onOpenAccounting && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenAccounting();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <BookOpen className="w-4 h-4 text-indigo-700" />
                      <span>Contabilidad · Conciliación</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-indigo-50 text-indigo-800 border border-indigo-200">
                      Cuentas
                    </span>
                  </button>
                )}

                {/* 3D. STAFF AUTORIZADO: Acceso Directo a Módulo Venta */}
                {(userSession.role === 'admin' || userSession.role === 'employee') && hasSalesAccess(userSession) && onOpenSales && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenSales();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <TrendingUp className="w-4 h-4 text-[#B9522F]" />
                      <span>Venta · Cierres y Tableros</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-amber-50 text-amber-900 border border-amber-200">
                      Ventas
                    </span>
                  </button>
                )}

                {/* 4. CLIENT ONLY: Armador de Uniformes */}
                {userSession.role === 'client' && onOpenUniformSimulator && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenUniformSimulator();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-[#FDB813]" />
                      <span>Armador de Uniformes</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-amber-100 text-amber-900">
                      Virtual
                    </span>
                  </button>
                )}

                {/* 5. CLIENT (Empresas): Portal de Talles */}
                {userSession.role === 'client' && userSession.clientType === 'empresa' && onOpenSizingPortal && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenSizingPortal();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Shirt className="w-4 h-4 text-[#18231C]" />
                      <span>Portal de Talles Colaboradores</span>
                    </div>
                  </button>
                )}

                {/* 6. CLIENT ONLY: Estado de mi pedido (Seguimiento en Vivo) */}
                {userSession.role === 'client' && onOpenOrderTracking && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenOrderTracking();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] bg-blue-50/60 hover:bg-blue-100/80 rounded-xs transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-2">
                      <Package className="w-4 h-4 text-blue-600" />
                      <span>Estado de mi pedido</span>
                    </div>
                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-blue-600 text-white">
                      En Vivo
                    </span>
                  </button>
                )}

                {/* 6B. TODOS LOS USUARIOS LOGUEADOS: Chat / Mensajes */}
                {onOpenChat && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenChat();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <MessageSquare className="w-4 h-4 text-blue-600" />
                      <span>{theme?.siteTexts?.chatNavBtnText || 'Chat / Mensajes'}</span>
                    </div>
                    {unreadChatCount > 0 && (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-full bg-red-600 text-white tabular-nums">
                        +{unreadChatCount} {unreadChatCount === 1 ? 'NUEVO' : 'NUEVOS'}
                      </span>
                    )}
                  </button>
                )}

                {/* 7. Perfil & Seguridad (Visible para Admin, Empleados y Clientes) */}
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenProfile();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs font-bold text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer group"
                  >
                    <div className="flex items-center gap-2">
                      <UserIcon className="w-4 h-4 text-[#8C827A]" />
                      <span>{userSession.role === 'client' ? 'Mi Perfil & Datos de Entrega' : 'Mi Perfil & Seguridad'}</span>
                    </div>
                    {(userSession.role === 'admin' || userSession.role === 'employee') && (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded-xs bg-[#B9522F]/10 text-[#B9522F] border border-[#B9522F]/20">
                        2FA / QR
                      </span>
                    )}
                  </button>
                )}

                {/* 8. CLIENT ONLY: Mi Pedido */}
                {userSession.role === 'client' && (
                  <button
                    type="button"
                    onClick={() => {
                      setDropdownOpen(false);
                      onOpenCart();
                    }}
                    className="w-full flex items-center justify-between px-3 py-2 text-left text-xs text-[#4A453F] hover:text-[#18231C] hover:bg-[#FAF8F5] rounded-xs transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <ShoppingBag className="w-4 h-4 text-[#8C827A]" />
                      <span>Mi Pedido</span>
                    </div>
                    {cartCount > 0 && (
                      <span 
                        style={{ backgroundColor: accent, color: '#18231C' }}
                        className="text-[10px] font-black px-1.5 py-0.2 rounded-full"
                      >
                        {cartCount}
                      </span>
                    )}
                  </button>
                )}
              </div>

              {/* Logout Footer */}
              <div className="p-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    onLogout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-left text-xs text-[#8C827A] hover:text-red-700 hover:bg-red-50/70 rounded-xs transition-colors cursor-pointer font-medium"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Cerrar Sesión</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
      ) : (
        <button
          id="btn-nav-ingresar"
          type="button"
          onClick={onOpenAuth}
          style={{
            backgroundColor: theme?.navbarButtonBg || (isDarkHeader ? accent : primaryBg),
            color: theme?.navbarButtonTextColor || (isDarkHeader ? '#18231C' : '#F5F2EC')
          }}
          className="px-4 sm:px-5 py-2 rounded-xs text-[11px] uppercase tracking-[0.25em] font-bold transition-all shadow-2xs hover:brightness-110 cursor-pointer shrink-0"
        >
          {theme?.siteTexts?.loginButtonText || 'INGRESAR'}
        </button>
      )}

    </div>
  );
};
