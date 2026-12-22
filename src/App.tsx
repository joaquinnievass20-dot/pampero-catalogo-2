import React, { useState, useEffect, Suspense } from 'react';
import { 
  Product, 
  Promotion, 
  ThemeConfig, 
  BranchLocation, 
  UserSession, 
  CartItem, 
  MainCategory,
  DiscountCoupon,
  LookbookItem,
  CategoryHierarchyItem,
  VolumeDiscountRule,
  InternalChatThread,
  EmployeeAccount
} from './types';
import { 
  INITIAL_PRODUCTS, 
  INITIAL_PROMOTIONS, 
  INITIAL_THEME, 
  INITIAL_BRANCHES,
  INITIAL_COUPONS
} from './data/initialData';
import { INITIAL_LOOKBOOK } from './data/initialLookbook';
import { INITIAL_CATEGORY_HIERARCHY } from './data/categories';
import { 
  saveCatalogBackup, 
  loadCatalogBackup, 
  isServerCatalogReset, 
  syncBackupToServer 
} from './utils/backupManager';
import {
  isFirebaseReady,
  fetchFirestoreProducts,
  saveFirestoreProducts,
  fetchFirestoreStoreConfig,
  saveFirestoreStoreConfig,
  saveFirestoreBranches,
  subscribeToFirestoreBranches,
  subscribeToFirestoreStoreConfig,
  subscribeToFirestoreProducts,
  subscribeToFirestorePromotions,
  subscribeToFirestoreLookbook,
  saveFirestorePromotionsBatch,
  recordAuditLog,
  subscribeToAuthSession,
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
  isMasterAdminSession,
  logoutFirebaseAuth,
  subscribeToUserChatThreads,
  getChatParticipantKey,
  upsertUserPresence,
  removeUserPresence,
  db,
  getFirebaseDb,
} from './services/firebase';
import { doc, deleteDoc } from 'firebase/firestore';
import { ensureMasterAdminInitialized } from './utils/authInit';
import { mergeRemoteStoreTheme, hasThemeChanged } from './utils/themeMerge';
import {
  hasAdminPanelAccess,
  hasRRHHAccess,
  hasCostsAccess,
  hasFinanceAccess,
  hasAccountingAccess,
  hasSalesAccess,
  hasPricingAccess,
  hasDashboardsAccess,
  hasContactsAccess,
  hasCRMAccess,
  DashboardHubSectionKey,
} from './utils/permissions';
import { filterVisibleChatThreads } from './utils/chatHelpers';
import { trackAddToCart } from './utils/analytics';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { BranchOperatorAuthModal } from './components/BranchOperatorAuthModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { setActivePcOperator } from './utils/staffHelpers';
import { VisualEditorProvider } from './components/shared/VisualEditorContext';
import { ContextualHelpProvider } from './components/shared/ContextualHelpContext';
import { GlobalQuickTaskModal } from './components/shared/GlobalQuickTaskModal';
import { isColorDark, applyThemeToDocument } from './context/ThemeContext';
import { HorseshoeLoader, persistHorseshoeVariantLocal } from './components/HorseshoeLoader';
import type { AdminTabKey } from './components/AdminPanel';
import type { CRMTabKey } from './components/crm/CRMView';
import type { CostsSubTab } from './components/costs/CostsHubView';
import type { FinanceTabKey } from './components/finance/FinanceHubView';
import type { AccountingSubTab } from './components/costs/AccountingModulePanel';
import type { SalesTabKey } from './components/sales/SalesHubView';
import type { HelpModuleKey, HelpNavigationTarget } from './utils/contextualHelpCatalog';
import {
  classifyPresenceCategory,
  resolvePresenceViewLabel,
} from './utils/onlinePresenceHelpers';
import { 
  Settings, 
  MessageCircle, 
  Compass
} from 'lucide-react';

// Carga diferida (Code Splitting) de módulos pesados: el navegador descarga solo el módulo que abrís
const LandingHero = React.lazy(() => import('./components/LandingHero').then((m) => ({ default: m.LandingHero })));
const CatalogView = React.lazy(() => import('./components/CatalogView').then((m) => ({ default: m.CatalogView })));
const ProductDetailView = React.lazy(() => import('./components/ProductDetailView').then((m) => ({ default: m.ProductDetailView })));
const LookbookView = React.lazy(() => import('./components/LookbookView').then((m) => ({ default: m.LookbookView })));
const AuthView = React.lazy(() => import('./components/AuthView').then((m) => ({ default: m.AuthView })));
const AdminPanel = React.lazy(() => import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel })));
const CRMView = React.lazy(() => import('./components/crm/CRMView').then((m) => ({ default: m.CRMView })));
const RRHHView = React.lazy(() => import('./components/rrhh/RRHHView').then((m) => ({ default: m.RRHHView })));
const CostsHubView = React.lazy(() => import('./components/costs/CostsHubView').then((m) => ({ default: m.CostsHubView })));
const FinanceHubView = React.lazy(() => import('./components/finance/FinanceHubView').then((m) => ({ default: m.FinanceHubView })));
const AccountingHubView = React.lazy(() => import('./components/accounting/AccountingHubView').then((m) => ({ default: m.AccountingHubView })));
const SalesHubView = React.lazy(() => import('./components/sales/SalesHubView').then((m) => ({ default: m.SalesHubView })));
const PricingHubView = React.lazy(() => import('./components/pricing/PricingHubView').then((m) => ({ default: m.PricingHubView })));
const ContactsHubView = React.lazy(() => import('./components/contacts/ContactsHubView').then((m) => ({ default: m.ContactsHubView })));
const DashboardsHubView = React.lazy(() => import('./components/dashboards/DashboardsHubView').then((m) => ({ default: m.DashboardsHubView })));
const ClientUniformSimulatorView = React.lazy(() => import('./components/client/ClientUniformSimulatorView').then((m) => ({ default: m.ClientUniformSimulatorView })));
const ClientSizingPortalView = React.lazy(() => import('./components/client/ClientSizingPortalView').then((m) => ({ default: m.ClientSizingPortalView })));
const ClientOrderStatusView = React.lazy(() => import('./components/client/ClientOrderStatusView').then((m) => ({ default: m.ClientOrderStatusView })));
const HubView = React.lazy(() => import('./components/HubView').then((m) => ({ default: m.HubView })));
const QuoteDrawer = React.lazy(() => import('./components/QuoteDrawer').then((m) => ({ default: m.QuoteDrawer })));
const UserProfileModal = React.lazy(() => import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal })));
const InternalChatModal = React.lazy(() => import('./components/InternalChatModal').then((m) => ({ default: m.InternalChatModal })));

const ModuleLoaderFallback: React.FC = () => <HorseshoeLoader label="Cargando módulo..." />;

interface AppErrorBoundaryProps {
  children: React.ReactNode;
  onRecover: () => void;
}

interface AppErrorBoundaryState {
  hasError: boolean;
}

class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  declare props: AppErrorBoundaryProps;
  declare state: AppErrorBoundaryState;
  declare setState: (
    next: Partial<AppErrorBoundaryState> | ((prev: AppErrorBoundaryState) => Partial<AppErrorBoundaryState>)
  ) => void;

  constructor(props: AppErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }
  componentDidCatch(error: any) {
    console.error('[APP ERROR BOUNDARY]', error);
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F5F2EC] p-6">
          <div className="max-w-md w-full bg-white border border-[#DCD4C9] rounded-xs p-6 text-center space-y-4 shadow-lg">
            <h2 className="font-display font-bold text-xl uppercase tracking-wider text-[#18231C]">
              Se produjo un inconveniente en la vista
            </h2>
            <p className="text-xs text-[#6F6860]">
              Podés volver al inicio de forma segura sin perder tus datos guardados.
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false });
                this.props.onRecover();
              }}
              className="px-5 py-2.5 bg-[#18231C] hover:bg-black text-white rounded-xs text-xs font-bold uppercase tracking-wider cursor-pointer"
            >
              Volver al Inicio
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  // Category sanitizer to ensure categories are cleanly mapped without inventing values for empty fields
  const sanitizeCategory = (rawCat: any): MainCategory => {
    if (!rawCat || !String(rawCat).trim()) return '' as MainCategory;
    const str = String(rawCat).trim();
    if (str === 'Mujer' || str === '1') return 'Mujer';
    if (str === 'Infantil' || str === '2') return 'Infantil';
    if (str === 'Venta Corporativa' || str === '3') return 'Venta Corporativa';
    if (str === 'Hombre') return 'Hombre';
    const s = str.toLowerCase();
    if (s.includes('mujer')) return 'Mujer';
    if (s.includes('infan') || s.includes('niñ')) return 'Infantil';
    if (s.includes('corp') || s.includes('venta')) return 'Venta Corporativa';
    return str as MainCategory;
  };

  // 1. Theme Configuration
  const [theme, setTheme] = useState<ThemeConfig>(() => {
    try {
      const saved = localStorage.getItem('pampero_theme_config');
      if (saved) {
        const parsed = JSON.parse(saved);
        return mergeRemoteStoreTheme(INITIAL_THEME, parsed, parsed?.siteTexts || parsed?.screenTexts);
      }
      return INITIAL_THEME;
    } catch {
      return INITIAL_THEME;
    }
  });

  // Sync theme CSS variables, horseshoe loader variant, GPU effects toggle and global font
  useEffect(() => {
    applyThemeToDocument(theme);
    if (theme.loaderHorseshoeVariant) {
      persistHorseshoeVariantLocal(theme.loaderHorseshoeVariant);
    }
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('pampero-reduced-fx', theme.enableUiEffects === false);
    }
  }, [theme]);

  // 2. Catalog Products State (initialized from indestructible local backup or defaults)
  const [products, setProducts] = useState<Product[]>(() => {
    const backup = loadCatalogBackup();
    if (backup && backup.length > 0) {
      return backup;
    }
    return INITIAL_PRODUCTS;
  });

  // Global search query
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Real-time catalog & store synchronization function (Cloud Firestore + Express Server)
  const syncFromServer = async () => {
    // 1. Cloud Firestore: Authoritative for persistent storage across Vercel & devices
    if (isFirebaseReady()) {
      try {
        const firestoreProds = await fetchFirestoreProducts();
        if (firestoreProds && firestoreProds.length > 0) {
          const sanitized = firestoreProds.map((p: Product) => ({
            ...p,
            category: sanitizeCategory(p.category),
            section: p.section || '',
            subCategory: p.subCategory || '',
          }));
          setProducts(sanitized);
          saveCatalogBackup(sanitized);
        } else {
          try {
            const srvRes = await fetch('/api/products');
            if (srvRes.ok) {
              const srvData = await srvRes.json();
              if (Array.isArray(srvData.products) && srvData.products.length > 0) {
                setProducts(srvData.products);
                saveCatalogBackup(srvData.products);
              }
            }
          } catch {}
        }

        const firestoreConfig = await fetchFirestoreStoreConfig();
        if (firestoreConfig) {
          if (firestoreConfig.theme || firestoreConfig.siteTexts) {
            setTheme((prev) => {
              const merged = mergeRemoteStoreTheme(prev, firestoreConfig.theme, firestoreConfig.siteTexts);
              try {
                localStorage.setItem('pampero_theme_config', JSON.stringify(merged));
                localStorage.setItem('pampero_catalog_theme', JSON.stringify(merged));
              } catch {}
              return merged;
            });
          }
          if (Array.isArray(firestoreConfig.promotions) && firestoreConfig.promotions.length > 0) {
            setPromotions(firestoreConfig.promotions);
          }
          if (Array.isArray(firestoreConfig.branches) && firestoreConfig.branches.length > 0) {
            setBranches(firestoreConfig.branches);
            try {
              localStorage.setItem('pampero_catalog_branches', JSON.stringify(firestoreConfig.branches));
            } catch {}
          }
          if (Array.isArray(firestoreConfig.coupons)) {
            setCoupons(firestoreConfig.coupons);
            try {
              localStorage.setItem('pampero_discount_coupons', JSON.stringify(firestoreConfig.coupons));
            } catch {}
          }
          if (Array.isArray(firestoreConfig.categories) && firestoreConfig.categories.length > 0) {
            setCategories(firestoreConfig.categories);
            try {
              localStorage.setItem('pampero_catalog_categories', JSON.stringify(firestoreConfig.categories));
            } catch {}
          }
          if (Array.isArray(firestoreConfig.volumeDiscounts) && firestoreConfig.volumeDiscounts.length > 0) {
            setVolumeDiscounts(firestoreConfig.volumeDiscounts);
            try {
              localStorage.setItem('pampero_volume_discounts', JSON.stringify(firestoreConfig.volumeDiscounts));
            } catch {}
          }
          if (Array.isArray(firestoreConfig.lookbook) && firestoreConfig.lookbook.length > 0) {
            setLookbook(firestoreConfig.lookbook);
            try {
              localStorage.setItem('pampero_catalog_lookbook', JSON.stringify(firestoreConfig.lookbook));
            } catch {}
          }
        }
      } catch (_fErr) {
        // Silent fallback to keep console clean and avoid spamming errors
      }
    }
  };

  // Detectar enlace de acceso limpio (?acceso=login / ?login=1 / ?auth=login / ?mode=resetPassword)
  const [launchedWithCleanLogin] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const params = new URLSearchParams(window.location.search);
      const acceso = (params.get('acceso') || '').toLowerCase();
      const login = (params.get('login') || '').toLowerCase();
      const authParam = (params.get('auth') || '').toLowerCase();
      const mode = (params.get('mode') || '').toLowerCase();
      const isClean =
        acceso === 'login' ||
        login === '1' ||
        login === 'true' ||
        authParam === 'login' ||
        mode === 'resetpassword';
      if (isClean) {
        localStorage.removeItem('pampero_user_session');
        localStorage.removeItem('pampero_session');
        localStorage.removeItem('pampero_active_pc_operator');
        localStorage.removeItem('pampero_active_pc_operator_last_active');
        localStorage.setItem('pampero_explicit_logout', 'true');
        sessionStorage.removeItem('pampero_admin_session');
        sessionStorage.removeItem('pampero_active_view');
      }
      return isClean;
    } catch {
      return false;
    }
  });

  // Sync core store configuration & auth session in real-time (sin descargas duplicadas al arrancar)
  useEffect(() => {
    // 0. Ensure Master Admin profile exists safely
    ensureMasterAdminInitialized();

    if (launchedWithCleanLogin) {
      logoutFirebaseAuth().catch(() => {});
      try {
        const cleanUrl = window.location.pathname;
        window.history.replaceState(null, '', cleanUrl || '/');
      } catch {}
    }

    // Real-time Firestore configuration updates listener (sin llamar getDocs duplicado en paralelo)
    const unsubscribeFirestore = subscribeToFirestoreStoreConfig((remoteConfig) => {
      if (remoteConfig.theme || remoteConfig.siteTexts) {
        setTheme((prev) => {
          const merged = mergeRemoteStoreTheme(prev, remoteConfig.theme, remoteConfig.siteTexts);
          if (!hasThemeChanged(prev, merged)) return prev;
          try {
            localStorage.setItem('pampero_theme_config', JSON.stringify(merged));
            localStorage.setItem('pampero_catalog_theme', JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }
      if (Array.isArray(remoteConfig.categories) && remoteConfig.categories.length > 0) {
        setCategories((prev) => (JSON.stringify(prev) === JSON.stringify(remoteConfig.categories) ? prev : remoteConfig.categories!));
      }
      if (Array.isArray(remoteConfig.volumeDiscounts) && remoteConfig.volumeDiscounts.length > 0) {
        setVolumeDiscounts((prev) => (JSON.stringify(prev) === JSON.stringify(remoteConfig.volumeDiscounts) ? prev : remoteConfig.volumeDiscounts!));
      }
      if (Array.isArray(remoteConfig.branches) && remoteConfig.branches.length > 0) {
        setBranches((prev) => (JSON.stringify(prev) === JSON.stringify(remoteConfig.branches) ? prev : remoteConfig.branches!));
      }
      if (Array.isArray(remoteConfig.coupons)) {
        setCoupons((prev) => (JSON.stringify(prev) === JSON.stringify(remoteConfig.coupons) ? prev : remoteConfig.coupons!));
      }
      if (Array.isArray(remoteConfig.lookbook)) {
        setLookbook((prev) => (JSON.stringify(prev) === JSON.stringify(remoteConfig.lookbook) ? prev : remoteConfig.lookbook!));
      }
    });

    // Listener de autenticación y persistencia de sesión aislada
    const unsubscribeAuth = subscribeToAuthSession((session) => {
      if (session) {
        const isAdminSess =
          session.role === 'admin' ||
          session.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com';
        setUserSession(session);
        try {
          if (isAdminSess) {
            sessionStorage.setItem('pampero_admin_session', JSON.stringify(session));
            localStorage.removeItem('pampero_user_session');
          } else {
            localStorage.setItem('pampero_user_session', JSON.stringify(session));
            sessionStorage.removeItem('pampero_admin_session');
          }
        } catch {}
        setCart(loadCartFromStorage(session));
      } else {
        setUserSession(null);
        try {
          localStorage.removeItem('pampero_user_session');
          sessionStorage.removeItem('pampero_admin_session');
        } catch {}
      }
      setIsAuthResolving(false);
    });

    return () => {
      unsubscribeFirestore();
      unsubscribeAuth();
    };
  }, []);

  // 3. Promotions State (In-memory initial state empty, synchronized via Firestore onSnapshot)
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [isPromotionsLoading, setIsPromotionsLoading] = useState<boolean>(true);

  // 4. Mendoza Branches State
  const [branches, setBranches] = useState<BranchLocation[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_catalog_branches');
      return saved ? JSON.parse(saved) : INITIAL_BRANCHES;
    } catch {
      return INITIAL_BRANCHES;
    }
  });

  // 5. Discount Coupons State
  const [coupons, setCoupons] = useState<DiscountCoupon[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_discount_coupons');
      return saved ? JSON.parse(saved) : INITIAL_COUPONS;
    } catch {
      return INITIAL_COUPONS;
    }
  });

  // 6. User Session - Admin en sessionStorage (por pestaña), empleados/clientes en localStorage
  const [userSession, setUserSession] = useState<UserSession | null>(() => {
    try {
      if (launchedWithCleanLogin) return null;
      if (typeof window !== 'undefined' && localStorage.getItem('pampero_explicit_logout') === 'true') {
        localStorage.removeItem('pampero_user_session');
        sessionStorage.removeItem('pampero_admin_session');
        return null;
      }
      const adminTabSaved = sessionStorage.getItem('pampero_admin_session');
      if (adminTabSaved) {
        const parsedAdmin: UserSession = JSON.parse(adminTabSaved);
        if (parsedAdmin) {
          const isMaster = parsedAdmin.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com';
          if (isMaster) {
            return {
              ...parsedAdmin,
              name: 'Joaquín Nievas',
              clientData: {
                ...(parsedAdmin.clientData || {}),
                fullName: 'Joaquín Nievas',
              },
            };
          }
          return parsedAdmin;
        }
      }
      const saved = localStorage.getItem('pampero_user_session');
      if (saved) {
        const parsed: UserSession = JSON.parse(saved);
        if (
          parsed &&
          (parsed.role === 'admin' || parsed.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com')
        ) {
          localStorage.removeItem('pampero_user_session');
          return null;
        }
        return parsed;
      }
      return null;
    } catch {
      return null;
    }
  });

  // Flag to wait for Firebase Auth resolution before executing any redirect / session expulsion
  const [isAuthResolving, setIsAuthResolving] = useState<boolean>(true);

  // Helper functions for isolated cart persistence per active user ID
  const getCartStorageKey = (session: UserSession | null): string => {
    if (session?.id) return `pampero_cart_${session.id}`;
    if (session?.email) return `pampero_cart_${session.email.toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
    return 'pampero_cart_guest';
  };

  const loadCartFromStorage = (session: UserSession | null): CartItem[] => {
    try {
      const key = getCartStorageKey(session);
      const saved = localStorage.getItem(key);
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed.filter((it: any) => it && it.product && typeof it.product === 'object' && it.quantity > 0);
      }
      return [];
    } catch {
      return [];
    }
  };

  // 7. Quotation Cart (isolated per user ID, guest fallback)
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const savedSession = localStorage.getItem('pampero_user_session');
      const session = savedSession ? JSON.parse(savedSession) : null;
      return loadCartFromStorage(session);
    } catch {
      return loadCartFromStorage(null);
    }
  });

  const [isProfileOpen, setIsProfileOpen] = useState(false);

  // Real-time Internal Chat State
  const [chatThreads, setChatThreads] = useState<InternalChatThread[]>([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInitialThreadId, setChatInitialThreadId] = useState<string | undefined>(undefined);

  const openChatModal = (threadId?: string) => {
    setChatInitialThreadId(threadId);
    setIsChatOpen(true);
  };

  useEffect(() => {
    if (!userSession) {
      setChatThreads([]);
      return;
    }
    const participantKey = getChatParticipantKey(userSession);
    if (!participantKey) return;
    const unsubChat = subscribeToUserChatThreads(participantKey, (threads) => {
      setChatThreads(threads);
    });
    return () => unsubChat();
  }, [userSession]);

  const [liveEmployeesForChat, setLiveEmployeesForChat] = useState<EmployeeAccount[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('pampero_employees') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!userSession) return;
    const unsubEmps = subscribeToFirestoreEmployees((list) => {
      setLiveEmployeesForChat(Array.isArray(list) ? list : []);
    });
    return () => unsubEmps();
  }, [userSession]);

  const myChatKey = userSession ? getChatParticipantKey(userSession) : '';
  const visibleChatThreads = myChatKey
    ? filterVisibleChatThreads(chatThreads, myChatKey, liveEmployeesForChat)
    : [];
  const unreadChatThreads = myChatKey
    ? visibleChatThreads.filter((t) => ((t.unreadCounts?.[myChatKey] ?? (t as any).unreadBy?.[myChatKey]) || 0) > 0)
    : [];
  const unreadChatCount = myChatKey
    ? visibleChatThreads.reduce((sum, t) => sum + ((t.unreadCounts?.[myChatKey] ?? (t as any).unreadBy?.[myChatKey]) || 0), 0)
    : 0;

  // Lookbook State - initializes empty to avoid ghost images, rendered exclusively from Firestore
  const [lookbook, setLookbook] = useState<LookbookItem[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_catalog_lookbook');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Dynamic Categories & Hierarchy State
  const [categories, setCategories] = useState<CategoryHierarchyItem[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_catalog_categories');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return INITIAL_CATEGORY_HIERARCHY;
  });

  // Volume Discounts Rules State
  const [volumeDiscounts, setVolumeDiscounts] = useState<VolumeDiscountRule[]>(() => {
    try {
      const saved = localStorage.getItem('pampero_volume_discounts');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [
      {
        id: 'vol-1',
        name: 'Mayorista +10 Unidades',
        minQuantity: 10,
        discountPercentage: 10,
        category: 'Todas',
        applicableCategory: 'ALL',
        active: true,
        isActive: true,
      },
      {
        id: 'vol-2',
        name: 'Corporativo Industrial +20 Unid.',
        minQuantity: 20,
        discountPercentage: 15,
        category: 'Venta Corporativa',
        applicableCategory: 'Venta Corporativa',
        active: true,
        isActive: true,
      }
    ];
  });

  // 8. Navigation State
  // View Modes:
  // 'landing' -> Hero with sliding covers & category cards (Screenshot 2)
  // 'auth'    -> Login / Register / Admin Login (Screenshot 1)
  // 'catalog' -> Full catalog with sidebar lines, colors, sort & grid (Screenshot 3)
  // 'product_detail' -> Product detail (Screenshot 4)
  // 'admin'   -> Admin panel (requires admin authentication)
  // 'lookbook' -> Interactive campaign lookbook with hotspots
  // 'crm'      -> Internal Kanban management system
  // 'uniform_simulator' -> Client 3D / live uniform embroidery simulator
  // 'sizing_portal'     -> Client digital employee sizing portal
  // 'order_tracking'    -> Client live order status view (Kanban phase tracking)
  // 'hub'               -> Internal staff & admin hub with large action cards
  const [viewMode, setViewMode] = useState<'landing' | 'auth' | 'catalog' | 'product_detail' | 'admin' | 'lookbook' | 'crm' | 'rrhh' | 'costs' | 'finance' | 'accounting' | 'sales' | 'pricing' | 'contacts' | 'dashboards' | 'uniform_simulator' | 'sizing_portal' | 'order_tracking' | 'hub'>(() => {
    if (launchedWithCleanLogin) return 'auth';
    try {
      const saved = sessionStorage.getItem('pampero_active_view');
      const internalViews = ['admin', 'hub', 'crm', 'rrhh', 'costs', 'finance', 'accounting', 'sales', 'pricing', 'contacts', 'dashboards'];
      if (saved && internalViews.includes(saved) && !userSession) {
        return 'landing';
      }
      if (saved && ['landing', 'auth', 'catalog', 'product_detail', 'admin', 'lookbook', 'crm', 'rrhh', 'costs', 'finance', 'accounting', 'sales', 'pricing', 'contacts', 'dashboards', 'uniform_simulator', 'sizing_portal', 'order_tracking', 'hub'].includes(saved)) {
        return saved as any;
      }
    } catch {}
    return 'landing';
  });
  const [authInitialTab, setAuthInitialTab] = useState<'login' | 'register' | 'admin'>('login');
  const [authInitialType, setAuthInitialType] = useState<'consumidor' | 'empresa'>('consumidor');
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTabKey | undefined>(undefined);
  const [dashboardsInitialSection, setDashboardsInitialSection] = useState<DashboardHubSectionKey>('resumen');
  const [costsInitialTab, setCostsInitialTab] = useState<CostsSubTab | undefined>(undefined);
  const [costsInitialEditInvoiceId, setCostsInitialEditInvoiceId] = useState<string | undefined>(undefined);
  const [financeInitialTab, setFinanceInitialTab] = useState<FinanceTabKey | undefined>(undefined);
  const [accountingInitialTab, setAccountingInitialTab] = useState<AccountingSubTab | undefined>(undefined);
  const [salesInitialTab, setSalesInitialTab] = useState<SalesTabKey | undefined>(undefined);
  const [pricingInitialQuoteSubView, setPricingInitialQuoteSubView] = useState<
    'builder' | 'approvals' | 'history' | undefined
  >(undefined);

  const openDashboards = (section: DashboardHubSectionKey = 'resumen') => {
    setDashboardsInitialSection(section);
    setViewMode('dashboards');
  };

  const openFinanceModule = (tab: FinanceTabKey = 'overview') => {
    setFinanceInitialTab(tab);
    setViewMode('finance');
  };

  const openAccountingModule = (tab: AccountingSubTab = 'ledger') => {
    setAccountingInitialTab(tab);
    setViewMode('accounting');
  };

  const openCostsModule = (tab?: CostsSubTab, editInvoiceId?: string) => {
    if (tab === 'checks' || tab === 'petty_cash') {
      openFinanceModule('treasury');
      return;
    }
    if (tab === 'accounting') {
      openAccountingModule('ledger');
      return;
    }
    setCostsInitialTab(tab);
    setCostsInitialEditInvoiceId(editInvoiceId);
    setViewMode('costs');
  };

  const openSalesModule = (tab?: SalesTabKey) => {
    setSalesInitialTab(tab);
    setViewMode('sales');
  };

  const openPricingModule = (quoteSubView?: 'builder' | 'approvals' | 'history') => {
    setPricingInitialQuoteSubView(quoteSubView);
    setViewMode('pricing');
  };

  const openCRMModule = (tab: CRMTabKey = 'overview') => {
    setCrmActiveTab(tab);
    setViewMode('crm');
  };

  const openAdminModule = (tab?: AdminTabKey) => {
    setAdminInitialTab(tab);
    setViewMode('admin');
  };

  useEffect(() => {
    try {
      sessionStorage.setItem('pampero_active_view', viewMode);
    } catch {}
  }, [viewMode]);

  // Real-time online presence heartbeat for internal staff (Admins, Encargados, Sucursales, Colaboradores)
  useEffect(() => {
    if (!userSession || (userSession.role !== 'admin' && userSession.role !== 'employee')) {
      return;
    }

    let sessionId = '';
    try {
      sessionId = sessionStorage.getItem('pampero_presence_session_id') || '';
      if (!sessionId) {
        sessionId = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        sessionStorage.setItem('pampero_presence_session_id', sessionId);
      }
    } catch {
      sessionId = `sess_${userSession.id || 'user'}`;
    }

    const sendHeartbeat = () => {
      let activeOperatorName = '';
      try {
        const rawOp = sessionStorage.getItem('pampero_active_branch_operator');
        if (rawOp) {
          const parsed = JSON.parse(rawOp);
          activeOperatorName = String(parsed?.name || '').trim();
        }
        if (!activeOperatorName) {
          activeOperatorName = String(localStorage.getItem('pampero_active_pc_operator') || '').trim();
        }
      } catch {}

      const { category, roleLabel } = classifyPresenceCategory({
        role: userSession.role,
        sellerRole: userSession.sellerRole,
        isBranchAccount: userSession.isBranchAccount,
        email: userSession.email,
        name: userSession.name,
        activeOperatorName,
      });

      upsertUserPresence({
        sessionId,
        userId: userSession.id,
        userName: activeOperatorName
          ? `${activeOperatorName} (${userSession.name || userSession.branch || 'Sucursal'})`
          : userSession.name || userSession.email?.split('@')[0] || 'Usuario',
        userEmail: userSession.email || '',
        category,
        roleLabel,
        branch: userSession.branch || '',
        activeView: viewMode,
        activeViewLabel: resolvePresenceViewLabel(viewMode),
        activeOperatorName: activeOperatorName || undefined,
        deviceType: typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop',
      }).catch(() => {});
    };

    sendHeartbeat();
    const interval = window.setInterval(sendHeartbeat, 35_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sendHeartbeat();
    };
    const onUnload = () => {
      removeUserPresence(sessionId).catch(() => {});
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('pagehide', onUnload);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('pagehide', onUnload);
    };
  }, [userSession, viewMode]);

  // Suscripciones bajo demanda para catálogo, promociones y lookbook:
  // No descargan el catálogo entero al entrar al Hub, Costos, RRHH, Contactos o Tableros.
  const viewNeedsProducts =
    viewMode === 'catalog' ||
    viewMode === 'product_detail' ||
    viewMode === 'lookbook' ||
    viewMode === 'admin' ||
    viewMode === 'crm' ||
    viewMode === 'sales' ||
    viewMode === 'pricing';
  const viewNeedsPromotions =
    viewMode === 'landing' || viewMode === 'catalog' || viewMode === 'admin';
  const viewNeedsLookbook =
    viewMode === 'landing' || viewMode === 'lookbook' || viewMode === 'admin';

  useEffect(() => {
    if (!viewNeedsProducts) return;
    const unsubscribeProducts = subscribeToFirestoreProducts((remoteProducts) => {
      if (Array.isArray(remoteProducts) && remoteProducts.length > 0) {
        setProducts((prev) => {
          if (prev.length === remoteProducts.length) {
            const hasDifference = remoteProducts.some((rp, i) => {
              const p = prev[i];
              return (
                !p ||
                p.id !== rp.id ||
                p.name !== rp.name ||
                p.price !== rp.price ||
                p.corporatePrice !== rp.corporatePrice ||
                p.image !== rp.image ||
                Boolean(p.inStock) !== Boolean(rp.inStock) ||
                p.category !== rp.category ||
                (p.section || '') !== (rp.section || '') ||
                (p.subCategory || '') !== (rp.subCategory || '') ||
                JSON.stringify(p.specialSizeRanges || []) !==
                  JSON.stringify(rp.specialSizeRanges || [])
              );
            });
            if (!hasDifference) return prev;
          }
          const sanitized = remoteProducts.map((p) => ({
            ...p,
            category: sanitizeCategory(p.category),
            section: p.section || '',
            subCategory: p.subCategory || '',
          }));
          saveCatalogBackup(sanitized);
          return sanitized;
        });
      }
    });
    return () => unsubscribeProducts();
  }, [viewNeedsProducts]);

  useEffect(() => {
    if (!viewNeedsPromotions) return;
    const unsubscribePromotions = subscribeToFirestorePromotions(
      (remotePromos) => {
        if (Array.isArray(remotePromos)) {
          setPromotions((prev) => {
            if (prev.length === remotePromos.length && JSON.stringify(prev) === JSON.stringify(remotePromos)) {
              return prev;
            }
            return remotePromos;
          });
          setIsPromotionsLoading(false);
        }
      },
      () => {
        setIsPromotionsLoading(false);
      }
    );
    return () => unsubscribePromotions();
  }, [viewNeedsPromotions]);

  useEffect(() => {
    if (!viewNeedsLookbook) return;
    const unsubscribeLookbook = subscribeToFirestoreLookbook((remoteLooks) => {
      if (Array.isArray(remoteLooks)) {
        setLookbook((prev) => {
          if (prev.length === remoteLooks.length && JSON.stringify(prev) === JSON.stringify(remoteLooks)) {
            return prev;
          }
          return remoteLooks;
        });
      }
    });
    return () => unsubscribeLookbook();
  }, [viewNeedsLookbook]);

  // Filtering, Selected Product & CRM Active Tab
  const [currentCategory, setCurrentCategory] = useState<MainCategory>('Hombre');
  const [currentSection, setCurrentSection] = useState<string>('Todos');
  const [currentSubCategory, setCurrentSubCategory] = useState<string>('Todos');
  const [activePromoFilter, setActivePromoFilter] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [crmActiveTab, setCrmActiveTab] = useState<CRMTabKey>('overview');

  // Browser History (Atrás / Adelante del navegador)
  const productsRef = React.useRef<Product[]>(products);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const isRestoringHistoryRef = React.useRef<boolean>(false);
  const hasInitializedHistoryRef = React.useRef<boolean>(false);
  const replaceNextHistoryRef = React.useRef<boolean>(false);
  const lastHistoryKeyRef = React.useRef<string>('');

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      const st = event.state;
      if (!st || !st.__pamperoNav) return;
      isRestoringHistoryRef.current = true;
      setCurrentCategory(st.currentCategory || 'Hombre');
      setCurrentSection(st.currentSection || 'Todos');
      setCurrentSubCategory(st.currentSubCategory || 'Todos');
      setActivePromoFilter(st.activePromoFilter ?? null);
      if (st.crmActiveTab) {
        setCrmActiveTab(st.crmActiveTab as CRMTabKey);
      }
      if (st.productId) {
        const found = productsRef.current.find((p) => p.id === st.productId) || null;
        setSelectedProduct(found);
        setViewMode(found ? 'product_detail' : (st.viewMode === 'product_detail' ? 'catalog' : st.viewMode));
      } else {
        setSelectedProduct(null);
        setViewMode(st.viewMode || 'landing');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Global navigation bridge for custom extra buttons configured from Panel de Control
  useEffect(() => {
    const handleModuleNavigate = (ev: Event) => {
      const target = (ev as CustomEvent<{ target?: string }>)?.detail?.target;
      if (!target) return;
      if (target === 'hub') {
        setViewMode('hub');
      } else if (target === 'dashboards' && hasDashboardsAccess(userSession)) {
        openDashboards('resumen');
      } else if (target === 'sales' && hasSalesAccess(userSession)) {
        setViewMode('sales');
      } else if (target === 'costs' && hasCostsAccess(userSession)) {
        openCostsModule('invoices');
      } else if (target === 'finance' && hasFinanceAccess(userSession)) {
        openFinanceModule('overview');
      } else if (target === 'accounting' && hasAccountingAccess(userSession)) {
        openAccountingModule('ledger');
      } else if (target === 'crm' && hasCRMAccess(userSession)) {
        openCRMModule('overview');
      } else if (target === 'pricing' && hasPricingAccess(userSession)) {
        setViewMode('pricing');
      } else if (target === 'contacts' && hasContactsAccess(userSession)) {
        setViewMode('contacts');
      } else if (target === 'rrhh' && hasRRHHAccess(userSession)) {
        setViewMode('rrhh');
      } else if (target === 'admin' && hasAdminPanelAccess(userSession)) {
        openAdminModule(undefined);
      } else if (target === 'catalog') {
        setViewMode('catalog');
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    window.addEventListener('pampero:navigate', handleModuleNavigate as EventListener);
    return () => window.removeEventListener('pampero:navigate', handleModuleNavigate as EventListener);
  }, [userSession]);

  useEffect(() => {
    const navState = {
      __pamperoNav: true,
      viewMode,
      crmActiveTab: viewMode === 'crm' ? crmActiveTab : 'overview',
      productId: viewMode === 'product_detail' ? (selectedProduct?.id || null) : null,
      currentCategory,
      currentSection,
      currentSubCategory,
      activePromoFilter,
    };
    const stateKey = JSON.stringify(navState);
    const currentUrl = window.location.pathname + window.location.search;

    if (isRestoringHistoryRef.current) {
      isRestoringHistoryRef.current = false;
      lastHistoryKeyRef.current = stateKey;
      return;
    }

    if (!hasInitializedHistoryRef.current) {
      hasInitializedHistoryRef.current = true;
      lastHistoryKeyRef.current = stateKey;
      try {
        window.history.replaceState(navState, '', currentUrl);
      } catch {}
      return;
    }

    if (stateKey === lastHistoryKeyRef.current) {
      replaceNextHistoryRef.current = false;
      return;
    }

    lastHistoryKeyRef.current = stateKey;
    try {
      if (replaceNextHistoryRef.current) {
        replaceNextHistoryRef.current = false;
        window.history.replaceState(navState, '', currentUrl);
      } else {
        window.history.pushState(navState, '', currentUrl);
      }
    } catch {}
  }, [viewMode, crmActiveTab, selectedProduct?.id, currentCategory, currentSection, currentSubCategory, activePromoFilter]);

  // Quote Drawer
  const [isCartOpen, setIsCartOpen] = useState(false);
  const themeSaveTimeoutRef = React.useRef<any>(null);

  // Persist handlers - Writes directly to Cloud Firestore & updates local state
  const handleUpdateProducts = async (newProducts: Product[]) => {
    const sanitized = newProducts.map((p) => ({
      ...p,
      category: sanitizeCategory(p.category),
    }));
    setProducts(sanitized);
    saveCatalogBackup(sanitized);

    // 1. Persist to Cloud Firestore via Firebase SDK
    saveFirestoreProducts(sanitized);

    // Record audit event silently
    recordAuditLog({
      module: 'Catálogo de Productos',
      action: 'Actualizar Catálogo',
      details: `Catálogo sincronizado exitosamente con ${sanitized.length} productos`,
    });

    // 2. Persist to local server storage
    try {
      fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ products: sanitized }),
      }).catch(() => {});
    } catch {}
  };

  const handleDeleteProduct = async (id: string) => {
    const targetId = String(id || '').trim();

    try {
      const firestoreDb = db || getFirebaseDb();
      if (firestoreDb && targetId) {
        // deleteDoc(doc(db, 'productos', id)) con timeout para evitar congelamiento si la conexión se cuelga
        await Promise.race([
          (async () => {
            await deleteDoc(doc(firestoreDb, 'productos', targetId)).catch(() => {});
            await deleteDoc(doc(firestoreDb, 'products', targetId)).catch(() => {});
          })(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Timeout en llamada deleteDoc de Firestore')), 2000)
          ),
        ]);
      }
    } catch (error) {
      console.warn('[FIREBASE] Error al eliminar documento en backend (forzando eliminación en UI):', error);
      setProducts((prev) => {
        const remaining = prev.filter((p) => p.id !== id && String(p.id || '').trim() !== targetId && String(p.code || '').trim() !== targetId);
        saveCatalogBackup(remaining);
        return remaining;
      });
    } finally {
      setProducts((prev) => {
        const remaining = prev.filter((p) => {
          const pId = String(p.id || '').trim();
          const pCode = String(p.code || '').trim();
          const pName = String(p.name || '').trim();
          return p.id !== id && pId !== id && pId !== targetId && pCode !== id && pCode !== targetId && (targetId ? pName !== targetId : true);
        });
        saveCatalogBackup(remaining);
        return remaining;
      });

      // Record audit event
      recordAuditLog({
        module: 'Catálogo de Productos',
        action: 'Eliminar Producto',
        details: `Producto eliminado del catálogo (ID: ${targetId || id})`,
        metadata: { productId: targetId || id }
      });
    }
  };

  const handleUpdatePromotions = async (newPromos: Promotion[]) => {
    setPromotions(newPromos);
    // Persist strictly to Cloud Firestore via dedicated 'promotions' collection
    await saveFirestorePromotionsBatch(newPromos);
    saveFirestoreStoreConfig({ promotions: newPromos });
  };

  const handleUpdateTheme = async (newTheme: ThemeConfig) => {
    setTheme(newTheme);
    applyThemeToDocument(newTheme);
    try {
      localStorage.setItem('pampero_theme_config', JSON.stringify(newTheme));
      localStorage.setItem('pampero_catalog_theme', JSON.stringify(newTheme));
      if (newTheme.customLogoUrl) {
        localStorage.setItem('pampero_custom_logo', newTheme.customLogoUrl);
      }
      if (newTheme.logoHeight) {
        localStorage.setItem('pampero_logo_height', newTheme.logoHeight.toString());
      }
    } catch {}

    // Persist to Cloud Firestore with debounce to eliminate re-render storms during color dragging
    if (themeSaveTimeoutRef.current) {
      clearTimeout(themeSaveTimeoutRef.current);
    }
    themeSaveTimeoutRef.current = setTimeout(() => {
      saveFirestoreStoreConfig({ theme: newTheme });
      recordAuditLog({
        module: 'Diseño & Tema',
        action: 'Actualizar Tema',
        details: `Configuración visual actualizada (Color Navbar: ${newTheme.headerBgColor || 'Blanco'}, Principal: ${newTheme.primaryColor}, Fuente: ${newTheme.fontFamily})`,
      });
    }, 450);
  };

  const handleUpdateBranches = async (newBranches: BranchLocation[]) => {
    setBranches(newBranches);
    try {
      localStorage.setItem('pampero_catalog_branches', JSON.stringify(newBranches));
    } catch {}

    // Persist to Cloud Firestore via Firebase SDK (both 'branches' collection and store_config)
    saveFirestoreBranches(newBranches);
  };

  const handleUpdateCoupons = async (newCoupons: DiscountCoupon[]) => {
    setCoupons(newCoupons);
    try {
      localStorage.setItem('pampero_discount_coupons', JSON.stringify(newCoupons));
    } catch {}

    // Persist to Cloud Firestore via Firebase SDK
    saveFirestoreStoreConfig({ coupons: newCoupons });
  };

  const handleUpdateLookbook = async (newLookbook: LookbookItem[]) => {
    setLookbook(newLookbook);
    try {
      localStorage.setItem('pampero_catalog_lookbook', JSON.stringify(newLookbook));
    } catch {}

    // Persist to Cloud Firestore via Firebase SDK
    saveFirestoreStoreConfig({ lookbook: newLookbook });
  };

  const handleUpdateCategories = async (newCategories: CategoryHierarchyItem[]) => {
    setCategories(newCategories);
    try {
      localStorage.setItem('pampero_catalog_categories', JSON.stringify(newCategories));
    } catch {}

    // Persist to Cloud Firestore via Firebase SDK
    saveFirestoreStoreConfig({ categories: newCategories });
  };

  const handleUpdateVolumeDiscounts = async (newDiscounts: VolumeDiscountRule[]) => {
    setVolumeDiscounts(newDiscounts);
    try {
      localStorage.setItem('pampero_volume_discounts', JSON.stringify(newDiscounts));
    } catch {}

    // Persist to Cloud Firestore via Firebase SDK
    saveFirestoreStoreConfig({ volumeDiscounts: newDiscounts });
  };

  // Sincronización en tiempo real de permisos para empleados activos
  useEffect(() => {
    if (userSession?.role !== 'employee') return;
    const unsub = subscribeToFirestoreEmployees((list) => {
      try {
        localStorage.setItem('pampero_employees', JSON.stringify(list));
      } catch {}
      const cleanEmail = (userSession.email || '').toLowerCase().trim();
      const match = list.find(
        (e) =>
          (cleanEmail && (e.email || '').toLowerCase().trim() === cleanEmail) ||
          (userSession.id && e.id === userSession.id)
      );
      if (match) {
        if (!match.isBranchAccount && localStorage.getItem('pampero_active_pc_operator')) {
          try {
            localStorage.removeItem('pampero_active_pc_operator');
            localStorage.removeItem('pampero_active_pc_operator_last_active');
          } catch {}
        }
        setUserSession((prev) => {
          if (!prev) return prev;
          const changed =
            JSON.stringify(prev.allowedTabs || []) !== JSON.stringify(match.allowedTabs || []) ||
            JSON.stringify(prev.crmTabs || []) !== JSON.stringify(match.crmTabs || []) ||
            JSON.stringify(prev.costsTabs || []) !== JSON.stringify(match.costsTabs || []) ||
            Boolean(prev.costsTabsConfigured) !== Boolean(match.costsTabsConfigured) ||
            JSON.stringify(prev.financeTabs || []) !== JSON.stringify(match.financeTabs || []) ||
            Boolean(prev.financeTabsConfigured) !== Boolean(match.financeTabsConfigured) ||
            JSON.stringify(prev.salesTabs || []) !== JSON.stringify(match.salesTabs || []) ||
            Boolean(prev.salesTabsConfigured) !== Boolean(match.salesTabsConfigured) ||
            JSON.stringify(prev.pricingTabs || []) !== JSON.stringify(match.pricingTabs || []) ||
            Boolean(prev.pricingTabsConfigured) !== Boolean(match.pricingTabsConfigured) ||
            JSON.stringify(prev.dashboardSections || []) !== JSON.stringify(match.dashboardSections || []) ||
            Boolean(prev.dashboardsConfigured) !== Boolean(match.dashboardsConfigured) ||
            Boolean(prev.contactsConfigured) !== Boolean(match.contactsConfigured) ||
            Boolean(prev.panelTabsConfigured) !== Boolean(match.panelTabsConfigured) ||
            Boolean(prev.rrhhConfigured) !== Boolean(match.rrhhConfigured) ||
            Boolean(prev.canManageRRHH) !== Boolean(match.canManageRRHH) ||
            Boolean(prev.canControlTasks) !== Boolean(match.canControlTasks) ||
            Boolean(prev.isBranchAccount) !== Boolean(match.isBranchAccount) ||
            prev.sellerRole !== match.sellerRole ||
            prev.crmScope !== match.crmScope ||
            prev.branch !== match.branch;
          if (!changed) return prev;
          const updated: UserSession = {
            ...prev,
            allowedTabs: match.allowedTabs,
            crmTabs: match.crmTabs,
            costsTabs: match.costsTabs,
            costsTabsConfigured: match.costsTabsConfigured,
            financeTabs: match.financeTabs,
            financeTabsConfigured: match.financeTabsConfigured,
            salesTabs: match.salesTabs,
            salesTabsConfigured: match.salesTabsConfigured,
            pricingTabs: match.pricingTabs,
            pricingTabsConfigured: match.pricingTabsConfigured,
            dashboardSections: match.dashboardSections,
            dashboardsConfigured: match.dashboardsConfigured,
            contactsConfigured: match.contactsConfigured,
            panelTabsConfigured: match.panelTabsConfigured,
            rrhhConfigured: match.rrhhConfigured,
            canManageRRHH: match.canManageRRHH,
            canControlTasks: match.canControlTasks,
            isBranchAccount: Boolean(match.isBranchAccount),
            sellerRole: match.sellerRole,
            crmScope: match.crmScope,
            branch: match.branch,
          };
          try {
            localStorage.setItem('pampero_user_session', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      }
    });
    return () => unsub();
  }, [userSession?.role, userSession?.email, userSession?.id]);

  // Sincronización en tiempo real de permisos personalizados para Administradores (no maestros)
  useEffect(() => {
    if (userSession?.role !== 'admin' || isMasterAdminSession(userSession)) return;
    const unsub = subscribeToFirestoreUsers((list) => {
      try {
        localStorage.setItem('pampero_registered_users', JSON.stringify(list));
      } catch {}
      const cleanEmail = (userSession.email || '').toLowerCase().trim();
      const match = list.find(
        (u) =>
          (cleanEmail && (u.email || '').toLowerCase().trim() === cleanEmail) ||
          (userSession.id && u.id === userSession.id)
      );
      if (match) {
        setUserSession((prev) => {
          if (!prev) return prev;
          const changed =
            Boolean(prev.customPermissionsConfigured) !== Boolean(match.customPermissionsConfigured) ||
            JSON.stringify(prev.allowedTabs || []) !== JSON.stringify(match.allowedTabs || []) ||
            JSON.stringify(prev.crmTabs || []) !== JSON.stringify(match.crmTabs || []) ||
            Boolean(prev.crmTasksConfigured) !== Boolean(match.crmTasksConfigured) ||
            Boolean(prev.crmCalendarConfigured) !== Boolean(match.crmCalendarConfigured) ||
            JSON.stringify(prev.costsTabs || []) !== JSON.stringify(match.costsTabs || []) ||
            Boolean(prev.costsTabsConfigured) !== Boolean(match.costsTabsConfigured) ||
            JSON.stringify(prev.financeTabs || []) !== JSON.stringify(match.financeTabs || []) ||
            Boolean(prev.financeTabsConfigured) !== Boolean(match.financeTabsConfigured) ||
            JSON.stringify(prev.salesTabs || []) !== JSON.stringify(match.salesTabs || []) ||
            Boolean(prev.salesTabsConfigured) !== Boolean(match.salesTabsConfigured) ||
            JSON.stringify(prev.pricingTabs || []) !== JSON.stringify(match.pricingTabs || []) ||
            Boolean(prev.pricingTabsConfigured) !== Boolean(match.pricingTabsConfigured) ||
            JSON.stringify(prev.dashboardSections || []) !== JSON.stringify(match.dashboardSections || []) ||
            Boolean(prev.dashboardsConfigured) !== Boolean(match.dashboardsConfigured) ||
            Boolean(prev.contactsConfigured) !== Boolean(match.contactsConfigured) ||
            Boolean(prev.accountingConfigured) !== Boolean(match.accountingConfigured) ||
            Boolean(prev.panelTabsConfigured) !== Boolean(match.panelTabsConfigured) ||
            Boolean(prev.rrhhConfigured) !== Boolean(match.rrhhConfigured) ||
            Boolean(prev.canManageRRHH) !== Boolean(match.canManageRRHH) ||
            Boolean(prev.canControlTasks) !== Boolean(match.canControlTasks);
          if (!changed) return prev;
          const updated: UserSession = {
            ...prev,
            customPermissionsConfigured: Boolean(match.customPermissionsConfigured),
            allowedTabs: match.allowedTabs,
            crmTabs: match.crmTabs,
            crmTasksConfigured: match.crmTasksConfigured,
            crmCalendarConfigured: match.crmCalendarConfigured,
            costsTabs: match.costsTabs,
            costsTabsConfigured: match.costsTabsConfigured,
            financeTabs: match.financeTabs,
            financeTabsConfigured: match.financeTabsConfigured,
            salesTabs: match.salesTabs,
            salesTabsConfigured: match.salesTabsConfigured,
            pricingTabs: match.pricingTabs,
            pricingTabsConfigured: match.pricingTabsConfigured,
            dashboardSections: match.dashboardSections,
            dashboardsConfigured: match.dashboardsConfigured,
            contactsConfigured: match.contactsConfigured,
            accountingConfigured: match.accountingConfigured,
            panelTabsConfigured: match.panelTabsConfigured,
            rrhhConfigured: match.rrhhConfigured,
            canManageRRHH: match.canManageRRHH,
            canControlTasks: match.canControlTasks,
          };
          try {
            localStorage.setItem('pampero_user_session', JSON.stringify(updated));
          } catch {}
          return updated;
        });
      }
    });
    return () => unsub();
  }, [userSession?.role, userSession?.email, userSession?.id]);

  // Control de Rutas Estricto:
  useEffect(() => {
    // ¡CRÍTICO: No expulsar ni alterar la ruta del usuario mientras Firebase Auth resuelve la sesión!
    if (isAuthResolving) return;

    const isStaff = Boolean(
      userSession &&
      (userSession.role === 'admin' ||
       userSession.role === 'employee' ||
       (userSession as any).type === 'admin' ||
       (userSession as any).type === 'empleado' ||
       (userSession as any).type === 'vendedor' ||
       userSession.email?.toLowerCase() === 'joaquinnievass20@gmail.com')
    );

    if (isStaff) {
      const allowedViewsForStaff: Array<typeof viewMode> = [
        'hub',
        'admin',
        'crm',
        'rrhh',
        'costs',
        'finance',
        'accounting',
        'sales',
        'pricing',
        'contacts',
        'dashboards',
        'catalog',
        'landing',
        'product_detail',
        'lookbook',
        'uniform_simulator',
        'sizing_portal',
        'order_tracking',
      ];
      if (!allowedViewsForStaff.includes(viewMode)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'admin' && !hasAdminPanelAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'costs' && !hasCostsAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'finance' && !hasFinanceAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'accounting' && !hasAccountingAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'sales' && !hasSalesAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'pricing' && !hasPricingAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'rrhh' && !hasRRHHAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'crm' && !hasCRMAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'contacts' && !hasContactsAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      } else if (viewMode === 'dashboards' && !hasDashboardsAccess(userSession)) {
        replaceNextHistoryRef.current = true;
        setViewMode('hub');
      }
    } else {
      const restrictedInternalViews: Array<typeof viewMode> = ['hub', 'admin', 'crm', 'rrhh', 'costs', 'finance', 'accounting', 'sales', 'pricing', 'contacts', 'dashboards'];
      if (restrictedInternalViews.includes(viewMode)) {
        replaceNextHistoryRef.current = true;
        setViewMode(userSession ? 'catalog' : 'landing');
      }
    }
  }, [userSession, viewMode, isAuthResolving]);

  const handleLogin = (session: UserSession) => {
    const isAdminSess =
      session.role === 'admin' ||
      (session as any).type === 'admin' ||
      session.email?.toLowerCase().trim() === 'joaquinnievass20@gmail.com';
    try {
      localStorage.removeItem('pampero_explicit_logout');
      if (isAdminSess) {
        sessionStorage.setItem('pampero_admin_session', JSON.stringify(session));
        localStorage.removeItem('pampero_user_session');
      } else {
        localStorage.setItem('pampero_user_session', JSON.stringify(session));
        sessionStorage.removeItem('pampero_admin_session');
      }
    } catch {}
    setActivePcOperator('');
    setUserSession(session);

    // Cargar carrito específico del usuario autenticado
    const userCart = loadCartFromStorage(session);
    setCart(userCart);

    const isStaff = 
      session.role === 'admin' || 
      session.role === 'employee' || 
      (session as any).type === 'admin' || 
      (session as any).type === 'empleado' || 
      (session as any).type === 'vendedor' || 
      session.email?.toLowerCase() === 'joaquinnievass20@gmail.com';

    if (isStaff) {
      replaceNextHistoryRef.current = true;
      setViewMode('hub');
    } else {
      replaceNextHistoryRef.current = true;
      setViewMode('catalog');
    }
  };

  const handleLogout = () => {
    const currentKey = getCartStorageKey(userSession);
    try {
      const presenceSid = sessionStorage.getItem('pampero_presence_session_id');
      if (presenceSid) {
        removeUserPresence(presenceSid).catch(() => {});
        sessionStorage.removeItem('pampero_presence_session_id');
      }
      localStorage.removeItem(currentKey);
      localStorage.removeItem('pampero_cart_guest');
      localStorage.removeItem('pampero_quote_cart');
      localStorage.removeItem('pampero_user_session');
      localStorage.removeItem('pampero_session');
      localStorage.removeItem('pampero_active_pc_operator');
      localStorage.removeItem('pampero_active_pc_operator_last_active');
      localStorage.setItem('pampero_explicit_logout', 'true');
      sessionStorage.removeItem('pampero_admin_session');
      sessionStorage.setItem('pampero_active_view', 'landing');
    } catch {}

    setActivePcOperator('');
    setIsChatOpen(false);
    setIsProfileOpen(false);
    setIsCartOpen(false);
    setAdminInitialTab(undefined);
    setSalesInitialTab(undefined);
    setChatInitialThreadId(undefined);
    setChatThreads([]);
    setCart([]);
    setUserSession(null);
    replaceNextHistoryRef.current = true;
    setViewMode('landing');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    logoutFirebaseAuth().catch(() => {});
  };

  // Cart operations (isolated per active user key)
  const handleAddToCart = (
    product: Product,
    quantity = 1,
    color?: string,
    size?: string,
    specialSizeRange?: any,
    unitPriceAdjusted?: number,
    codeWithSuffix?: string
  ) => {
    trackAddToCart({
      product,
      quantity,
      size,
      color,
      unitPrice: unitPriceAdjusted ?? product.price,
    });

    setCart((prev) => {
      const targetCode = codeWithSuffix || (specialSizeRange?.suffix ? `${product.code}${specialSizeRange.suffix}` : product.code);
      const idx = prev.findIndex(
        (it) => it.product.id === product.id && 
                it.selectedColor === color && 
                it.selectedSize === size && 
                (it.codeWithSuffix || it.product.code) === targetCode
      );
      let updated: CartItem[];
      if (idx >= 0) {
        updated = [...prev];
        updated[idx].quantity += quantity;
      } else {
        updated = [
          ...prev,
          {
            product,
            quantity,
            selectedColor: color || product.availableColors?.[0] || 'Estándar',
            selectedSize: size || product.availableSizes?.[0] || 'Único',
            specialSizeRange,
            unitPriceAdjusted,
            codeWithSuffix: targetCode,
          },
        ];
      }
      try {
        const storageKey = getCartStorageKey(userSession);
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const handleUpdateCartQuantity = (
    productId: string,
    delta: number,
    color?: string,
    size?: string,
    codeWithSuffix?: string
  ) => {
    setCart((prev) => {
      const updated = prev
        .map((it) => {
          const matchProduct = it.product.id === productId;
          const matchColor = !color || it.selectedColor === color;
          const matchSize = !size || it.selectedSize === size;
          const matchCode = !codeWithSuffix || (it.codeWithSuffix || it.product.code) === codeWithSuffix;
          if (matchProduct && matchColor && matchSize && matchCode) {
            const newQ = it.quantity + delta;
            return newQ > 0 ? { ...it, quantity: newQ } : null;
          }
          return it;
        })
        .filter(Boolean) as CartItem[];
      try {
        const storageKey = getCartStorageKey(userSession);
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const handleRemoveFromCart = (
    productId: string,
    color?: string,
    size?: string,
    codeWithSuffix?: string
  ) => {
    setCart((prev) => {
      const updated = prev.filter((it) => {
        const matchProduct = it.product.id === productId;
        const matchColor = !color || it.selectedColor === color;
        const matchSize = !size || it.selectedSize === size;
        const matchCode = !codeWithSuffix || (it.codeWithSuffix || it.product.code) === codeWithSuffix;
        return !(matchProduct && matchColor && matchSize && matchCode);
      });
      try {
        const storageKey = getCartStorageKey(userSession);
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  const handleClearCart = () => {
    setCart([]);
    try {
      const storageKey = getCartStorageKey(userSession);
      localStorage.removeItem(storageKey);
      localStorage.removeItem('pampero_cart_guest');
    } catch {}
  };

  const handleUpdateCartItem = (index: number, updatedItem: CartItem) => {
    setCart((prev) => {
      const updated = [...prev];
      if (index >= 0 && index < updated.length) {
        updated[index] = updatedItem;
      }
      try {
        const storageKey = getCartStorageKey(userSession);
        localStorage.setItem(storageKey, JSON.stringify(updated));
      } catch {}
      return updated;
    });
  };

  // Navigation: Open Auth with specific config
  const openAuthScreen = (tab: 'login' | 'register' | 'admin' = 'register', type: 'consumidor' | 'empresa' = 'consumidor') => {
    setAuthInitialTab(tab);
    setAuthInitialType(type);
    setViewMode('auth');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Navigation: Open Catalog
  const openCatalogScreen = (promoFilter?: string | null, categoryFilter?: MainCategory | null) => {
    if (!userSession) {
      openAuthScreen('register', categoryFilter === 'Venta Corporativa' ? 'empresa' : 'consumidor');
      return;
    }
    if (categoryFilter) {
      setCurrentCategory(categoryFilter);
    }
    if (promoFilter) {
      setActivePromoFilter(promoFilter);
    } else {
      setActivePromoFilter(null);
    }
    setCurrentSection('Todos');
    setCurrentSubCategory('Todos');
    setViewMode('catalog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Open Product Detail
  const handleSelectProduct = (product: Product) => {
    setSelectedProduct(product);
    setViewMode('product_detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const totalCartCount = cart.reduce((acc, it) => acc + it.quantity, 0);

  const categoriesList: MainCategory[] = ['Hombre', 'Mujer', 'Infantil', 'Venta Corporativa'];

  const isInternalStaff =
    Boolean(userSession) && (userSession?.role === 'admin' || userSession?.role === 'employee');

  const helpNavPermissions = {
    canSeeSales: Boolean(userSession && hasSalesAccess(userSession)),
    canSeeCRM: Boolean(userSession && hasCRMAccess(userSession)),
    canSeeCosts: Boolean(userSession && hasCostsAccess(userSession)),
    canSeeFinance: Boolean(userSession && hasFinanceAccess(userSession)),
    canSeeAccounting: Boolean(userSession && hasAccountingAccess(userSession)),
    canSeePricing: Boolean(userSession && hasPricingAccess(userSession)),
    canSeeRRHH: Boolean(userSession && hasRRHHAccess(userSession)),
    canSeeDashboards: Boolean(userSession && hasDashboardsAccess(userSession)),
    canSeeContacts: Boolean(userSession && hasContactsAccess(userSession)),
    canSeeAdmin: Boolean(userSession && hasAdminPanelAccess(userSession)),
    canSeeChat: isInternalStaff,
  };

  const handleHelpNavigate = (target: HelpNavigationTarget) => {
    switch (target.module) {
      case 'hub':
        setViewMode('hub');
        break;
      case 'sales':
        openSalesModule(target.subTab as SalesTabKey | undefined);
        break;
      case 'crm':
        openCRMModule((target.subTab as CRMTabKey) || 'overview');
        break;
      case 'costs':
        openCostsModule(target.subTab as CostsSubTab | undefined);
        break;
      case 'finance':
        openFinanceModule((target.subTab as FinanceTabKey) || 'overview');
        break;
      case 'accounting':
        openAccountingModule((target.subTab as AccountingSubTab) || 'ledger');
        break;
      case 'pricing':
        openPricingModule(
          target.subTab === 'builder' ||
            target.subTab === 'approvals' ||
            target.subTab === 'history'
            ? target.subTab
            : undefined
        );
        break;
      case 'rrhh':
        setViewMode('rrhh');
        break;
      case 'dashboards':
        openDashboards((target.subTab as DashboardHubSectionKey) || 'resumen');
        break;
      case 'contacts':
        setViewMode('contacts');
        break;
      case 'admin':
        openAdminModule(target.subTab as AdminTabKey | undefined);
        break;
      case 'chat':
        openChatModal();
        break;
    }
  };

  const activeHelpModuleFallback: HelpModuleKey = (
    ['hub', 'sales', 'crm', 'costs', 'finance', 'accounting', 'pricing', 'rrhh', 'dashboards', 'contacts', 'admin'] as const
  ).includes(viewMode as any)
    ? (viewMode as HelpModuleKey)
    : 'hub';

  return (
    <AppErrorBoundary onRecover={() => {
      setIsChatOpen(false);
      setIsProfileOpen(false);
      setIsCartOpen(false);
      setViewMode('landing');
    }}>
    <VisualEditorProvider
      theme={theme}
      onUpdateTheme={handleUpdateTheme}
      userSession={userSession}
    >
    <ContextualHelpProvider
      userSession={userSession}
      navPermissions={helpNavPermissions}
      onNavigate={handleHelpNavigate}
      activeModuleFallback={activeHelpModuleFallback}
    >
    <div className="min-h-screen flex flex-col bg-[#F5F2EC] text-[#22201D] font-sans antialiased selection:bg-[#FDB813] selection:text-black">
      
      {/* Top Header shown on Landing, Catalog and Product Detail */}
      {(viewMode === 'landing' || viewMode === 'catalog' || viewMode === 'product_detail' || viewMode === 'lookbook') && (
        <Navbar
          currentCategory={currentCategory}
          currentSection={currentSection}
          currentSubCategory={currentSubCategory}
          onSelectCategory={(cat) => {
            setCurrentCategory(cat);
            setCurrentSection('Todos');
            setCurrentSubCategory('Todos');
            setActivePromoFilter(null);
            setViewMode('catalog');
          }}
          onSelectSection={(sec) => {
            setCurrentSection(sec);
            setCurrentSubCategory('Todos');
            setViewMode('catalog');
          }}
          onSelectSubCategory={(sub) => {
            setCurrentSubCategory(sub);
            setViewMode('catalog');
          }}
          searchQuery={searchQuery}
          onSearchChange={(q) => {
            setSearchQuery(q);
            if (viewMode !== 'catalog') setViewMode('catalog');
          }}
          cartCount={totalCartCount}
          onOpenCart={() => setIsCartOpen(true)}
          userSession={userSession}
          onOpenAuth={() => openAuthScreen('login', 'consumidor')}
          onLogout={handleLogout}
          onOpenAdmin={() => setViewMode('admin')}
          onOpenCRM={() => {
            setCrmActiveTab('overview');
            setViewMode('crm');
          }}
          onOpenRRHH={() => setViewMode('rrhh')}
          onOpenCosts={() => openCostsModule('invoices')}
          onOpenFinance={() => openFinanceModule('overview')}
          onOpenAccounting={() => openAccountingModule('ledger')}
          onOpenSales={() => setViewMode('sales')}
          onOpenHub={() => setViewMode('hub')}
          onOpenProfile={() => setIsProfileOpen(true)}
          onOpenLookbook={() => setViewMode('lookbook')}
          onOpenUniformSimulator={() => setViewMode('uniform_simulator')}
          onOpenSizingPortal={() => setViewMode('sizing_portal')}
          promotions={promotions}
          activePromoFilter={activePromoFilter}
          onSelectPromo={(promo) => {
            setActivePromoFilter(promo.tagFilter);
            setViewMode('catalog');
          }}
          theme={theme}
          unreadChatCount={unreadChatCount}
          onOpenChat={() => openChatModal()}
        />
      )}

      {/* Main View Router */}
      <main className="flex-1 w-full flex flex-col items-center">
        <Suspense fallback={<ModuleLoaderFallback />}>
        {/* VIEW 1: LANDING PAGE (Screenshot 2: Hero with sliding covers) */}
        {viewMode === 'landing' && (
          <LandingHero
            userSession={userSession}
            theme={theme}
            promotions={promotions}
            isPromotionsLoading={isPromotionsLoading}
            categoriesHierarchy={categories}
            onOpenAuth={openAuthScreen}
            onSelectCategory={(cat) => openCatalogScreen(null, cat)}
            onOpenCatalog={(promo, cat) => openCatalogScreen(promo, cat)}
            cartCount={totalCartCount}
            onOpenCart={() => setIsCartOpen(true)}
            onLogout={handleLogout}
            onOpenAdmin={() => setViewMode('admin')}
            onOpenCRM={() => {
              setCrmActiveTab('overview');
              setViewMode('crm');
            }}
            onOpenHub={() => setViewMode('hub')}
            onOpenUniformSimulator={() => setViewMode('uniform_simulator')}
            onOpenSizingPortal={() => setViewMode('sizing_portal')}
            onOpenProfile={() => setIsProfileOpen(true)}
            onOpenLookbook={() => setViewMode('lookbook')}
          />
        )}

        {/* VIEW 2: AUTH SCREEN (Screenshot 1: Pixel match, Consumer/Company tabs + Admin login) */}
        {viewMode === 'auth' && (
          <AuthView
            initialMode={authInitialTab}
            initialType={authInitialType}
            theme={theme}
            onLogin={handleLogin}
            onBackToHome={() => setViewMode('landing')}
          />
        )}

        {/* VIEW 3: CATALOG VIEW (Screenshot 3: Lines sidebar, colors, sort, 4-col products) */}
        {viewMode === 'catalog' && (
          <CatalogView
            currentCategory={currentCategory}
            onSelectCategory={setCurrentCategory}
            currentSection={currentSection}
            onSelectSection={setCurrentSection}
            currentSubCategory={currentSubCategory}
            onSelectSubCategory={setCurrentSubCategory}
            products={products}
            categoryHierarchy={categories}
            userSession={userSession}
            theme={theme}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            onViewProduct={handleSelectProduct}
            onViewProductDetail={handleSelectProduct}
            onQuickAdd={(prod) => handleAddToCart(prod, 1)}
            onBackToHome={() => setViewMode('landing')}
            activePromoFilter={activePromoFilter}
            onClearPromoFilter={() => setActivePromoFilter(null)}
            onOpenPromos={() => setActivePromoFilter('Promoción')}
          />
        )}

        {/* VIEW 4: PRODUCT DETAIL VIEW (Screenshot 4: Back button, square photo, colors, sizes, WhatsApp) */}
        {viewMode === 'product_detail' && selectedProduct && (
          <ProductDetailView
            product={selectedProduct}
            userSession={userSession}
            theme={theme}
            onBackToCatalog={() => setViewMode('catalog')}
            onAddToCart={(prod, col, sz, sRange, adjPrice, codeSuffix) =>
              handleAddToCart(prod, 1, col, sz, sRange, adjPrice, codeSuffix)
            }
          />
        )}

        {/* VIEW 5: LOOKBOOK INTERACTIVE VIEW */}
        {viewMode === 'lookbook' && (
          <LookbookView
            lookbook={lookbook}
            products={products}
            theme={theme}
            onBackToStore={() => setViewMode('catalog')}
            onSelectProduct={handleSelectProduct}
            onAddToCart={(prod) => handleAddToCart(prod, 1)}
          />
        )}

        {/* VIEW 6: ADMIN PANEL (Protected for admin or employees with granted Panel tabs) */}
        {viewMode === 'admin' && hasAdminPanelAccess(userSession) && (
          <AdminPanel
            isOpen={true}
            products={products}
            promotions={promotions}
            onUpdatePromotions={handleUpdatePromotions}
            setPromotions={setPromotions}
            theme={theme}
            branches={branches}
            coupons={coupons}
            lookbook={lookbook}
            categories={categories}
            onUpdateCategories={handleUpdateCategories}
            onUpdateProducts={handleUpdateProducts}
            onDeleteProduct={handleDeleteProduct}
            onUpdateTheme={handleUpdateTheme}
            onUpdateBranches={handleUpdateBranches}
            onUpdateCoupons={handleUpdateCoupons}
            onUpdateLookbook={handleUpdateLookbook}
            userSession={userSession}
            initialTab={adminInitialTab}
            onOpenPricingModule={() => {
              setAdminInitialTab(undefined);
              openPricingModule(undefined);
            }}
            onClose={() => {
              setAdminInitialTab(undefined);
              setViewMode('hub');
            }}
            onSelectPromoFilter={(promo) => {
              setActivePromoFilter(promo.tagFilter || promo.title);
              setViewMode('catalog');
            }}
          />
        )}
      

          {/* VIEW 7: CRM DASHBOARD */}
          {viewMode === 'crm' && (
            <CRMView
              userSession={userSession}
              onClose={() => setViewMode('hub')}
              theme={theme}
              products={products}
              categories={categories}
              onOpenAuth={() => openAuthScreen('admin', 'empresa')}
              unreadChatThreads={unreadChatThreads}
              onOpenChat={openChatModal}
              activeTab={crmActiveTab}
              onTabChange={setCrmActiveTab}
              onOpenDashboards={openDashboards}
            />
          )}

          {/* VIEW 8: UNIFORM SIMULATOR (Armador de Uniformes Virtual) */}
          {viewMode === 'uniform_simulator' && (
            <ClientUniformSimulatorView
              onBackToHome={() => setViewMode('landing')}
              theme={theme}
            />
          )}

          {/* VIEW 9: SIZING PORTAL (Portal de Talles para Empleados) */}
          {viewMode === 'sizing_portal' && (
            <ClientSizingPortalView
              onBackToHome={() => setViewMode('landing')}
              theme={theme}
              userSession={userSession}
            />
          )}

          {/* VIEW 10: SEGUIMIENTO EN VIVO DE PEDIDO (Vista Cliente: Estado de mi pedido) */}
          {viewMode === 'order_tracking' && (
            <ClientOrderStatusView
              userSession={userSession}
              theme={theme}
              onBackToHome={() => setViewMode('landing')}
              onOpenCatalog={() => setViewMode('catalog')}
              onOpenChat={openChatModal}
            />
          )}

          {/* VIEW 10B: RRHH (Fichaje GPS, Mi Legajo, Calendario y Vacaciones) */}
          {viewMode === 'rrhh' && userSession && hasRRHHAccess(userSession) && (
            <RRHHView
              userSession={userSession}
              theme={theme}
              branches={branches}
              onClose={() => setViewMode('hub')}
              onOpenAdminPanel={() => openAdminModule('rrhh_admin')}
            />
          )}

          {/* VIEW 10C: MÓDULO COSTOS (Facturas, Proveedores, Gastos y Rentabilidad) */}
          {viewMode === 'costs' && userSession && hasCostsAccess(userSession) && (
            <CostsHubView
              userSession={userSession}
              theme={theme}
              branches={branches}
              initialTab={costsInitialTab}
              initialEditInvoiceId={costsInitialEditInvoiceId}
              onOpenDashboards={openDashboards}
              onOpenSales={() => setViewMode('sales')}
              onOpenFinance={(tab) => openFinanceModule((tab as FinanceTabKey) || 'overview')}
              onOpenAccounting={() => openAccountingModule('ledger')}
              onClose={() => {
                setCostsInitialTab(undefined);
                setCostsInitialEditInvoiceId(undefined);
                setViewMode('hub');
              }}
            />
          )}

          {/* VIEW 10C-FIN: MÓDULO FINANZAS (Ctas. Ctes. Proveedores/Clientes, Tarjetas & MP, Caja Chica y Cheques) */}
          {viewMode === 'finance' && userSession && hasFinanceAccess(userSession) && (
            <FinanceHubView
              userSession={userSession}
              theme={theme}
              branches={branches}
              initialTab={financeInitialTab}
              onOpenCosts={(editInvoiceId) => openCostsModule('invoices', editInvoiceId)}
              onOpenAccounting={() => openAccountingModule('ledger')}
              onOpenSales={() => setViewMode('sales')}
              onClose={() => {
                setFinanceInitialTab(undefined);
                setViewMode('hub');
              }}
            />
          )}

          {/* VIEW 10C-ACC: MÓDULO CONTABILIDAD INDEPENDIENTE (Plan de Cuentas, Movimientos y Conciliación) */}
          {viewMode === 'accounting' && userSession && hasAccountingAccess(userSession) && (
            <AccountingHubView
              userSession={userSession}
              theme={theme}
              branches={branches}
              initialTab={accountingInitialTab}
              onOpenCosts={() => openCostsModule('invoices')}
              onOpenFinance={() => openFinanceModule('overview')}
              onOpenSales={() => setViewMode('sales')}
              onClose={() => {
                setAccountingInitialTab(undefined);
                setViewMode('hub');
              }}
            />
          )}

          {/* VIEW 10C2: MÓDULO VENTA (Cierres Dragonfish, Empresas, No Venta, Cta Cte y Bases) */}
          {viewMode === 'sales' && userSession && hasSalesAccess(userSession) && (
            <SalesHubView
              userSession={userSession}
              theme={theme}
              branches={branches}
              products={products}
              initialTab={salesInitialTab}
              onOpenDashboards={openDashboards}
              onOpenCosts={() => openCostsModule('costs')}
              onOpenSalesAdmin={() => openAdminModule('sales_studio')}
              onClose={() => {
                setSalesInitialTab(undefined);
                setViewMode('hub');
              }}
            />
          )}

          {/* VIEW 10C3: MÓDULO PRECIOS, PROVEEDORES & COTIZADOR */}
          {viewMode === 'pricing' && userSession && hasPricingAccess(userSession) && (
            <PricingHubView
              userSession={userSession}
              theme={theme}
              products={products}
              onUpdateProducts={handleUpdateProducts}
              initialQuoteSubView={pricingInitialQuoteSubView}
              onOpenAdminPricing={() => openAdminModule('prices')}
              onClose={() => setViewMode('hub')}
            />
          )}

          {/* VIEW 10D: CONTACTOS (Base Unificada: Colaboradores, Clientes, Proveedores, Cuentas Importantes) */}
          {viewMode === 'contacts' && userSession && hasContactsAccess(userSession) && (
            <ContactsHubView
              userSession={userSession}
              theme={theme}
              onOpenDashboards={openDashboards}
              onOpenCosts={() => openCostsModule('invoices')}
              onClose={() => setViewMode('hub')}
            />
          )}

          {/* VIEW 10E: CENTRO DE TABLEROS UNIFICADO */}
          {viewMode === 'dashboards' && userSession && hasDashboardsAccess(userSession) && (
            <DashboardsHubView
              userSession={userSession}
              theme={theme}
              branches={branches}
              initialSection={dashboardsInitialSection}
              onOpenSales={() => setViewMode('sales')}
              onOpenCosts={openCostsModule}
              onOpenFinance={openFinanceModule}
              onOpenAccounting={() => openAccountingModule('ledger')}
              onOpenCRM={openCRMModule}
              onOpenPricing={() => openPricingModule(undefined)}
              onOpenRRHH={() => setViewMode('rrhh')}
              onOpenAdminTab={openAdminModule}
              onClose={() => setViewMode('hub')}
            />
          )}

          {/* VIEW 11: HUB DE TRABAJO (Admin & Employee Work Hub) */}
          {viewMode === 'hub' && userSession && (
            <HubView
              userSession={userSession}
              theme={theme}
              onOpenCRM={() => openCRMModule('overview')}
              onOpenRRHH={() => setViewMode('rrhh')}
              onOpenCosts={() => openCostsModule('invoices')}
              onOpenFinance={() => openFinanceModule('overview')}
              onOpenAccounting={() => openAccountingModule('ledger')}
              onOpenSales={() => setViewMode('sales')}
              onOpenPricing={() => openPricingModule(undefined)}
              onOpenPricingApprovals={() => openPricingModule('approvals')}
              onOpenContacts={() => setViewMode('contacts')}
              onOpenDashboards={() => openDashboards('resumen')}
              onOpenAdmin={() => openAdminModule(undefined)}
              onOpenAdminPrices={() => openAdminModule('prices')}
              onOpenCatalog={() => setViewMode('catalog')}
              onLogout={handleLogout}
              onOpenProfile={() => setIsProfileOpen(true)}
              unreadChatCount={unreadChatCount}
              unreadChatThreads={unreadChatThreads}
              onOpenChat={openChatModal}
            />
          )}
        </Suspense>
        </main>

      {/* Footer (only shown on public storefront / client views, hidden on internal workspaces) */}
      {!(viewMode === 'hub' || viewMode === 'crm' || viewMode === 'rrhh' || viewMode === 'costs' || viewMode === 'finance' || viewMode === 'accounting' || viewMode === 'sales' || viewMode === 'pricing' || viewMode === 'contacts' || viewMode === 'dashboards' || viewMode === 'admin') && (
        <Footer
          theme={theme}
          branches={branches}
          onOpenAdmin={() => {
            if (hasAdminPanelAccess(userSession)) {
              setViewMode('admin');
            } else if (userSession?.role === 'employee') {
              setViewMode('hub');
            } else {
              openAuthScreen('admin', 'empresa');
            }
          }}
          onOpenCRM={() => {
            setCrmActiveTab('overview');
            setViewMode('crm');
          }}
          onOpenUniformSimulator={() => setViewMode('uniform_simulator')}
          onOpenSizingPortal={() => setViewMode('sizing_portal')}
          onSelectCategory={(cat) => openCatalogScreen(null, cat as MainCategory)}
          onOpenLookbook={() => setViewMode('lookbook')}
        />
      )}

      {/* Admin Floating Quick Access Button (only outside internal workspaces) */}
      {userSession?.role === 'admin' && !(viewMode === 'admin' || viewMode === 'hub' || viewMode === 'crm' || viewMode === 'rrhh' || viewMode === 'costs' || viewMode === 'finance' || viewMode === 'accounting' || viewMode === 'sales' || viewMode === 'pricing' || viewMode === 'contacts' || viewMode === 'dashboards') && (
        <button
          id="btn-admin-floating-quick"
          type="button"
          onClick={() => setViewMode('admin')}
          className="fixed bottom-6 left-6 z-40 px-4 py-2.5 rounded-xs bg-[#18231C] text-[#F5F2EC] border-2 shadow-2xl hover:bg-black transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-wider group"
          style={{ borderColor: theme.accentColor || '#FDB813' }}
          title="Panel de Control de Administrador"
        >
          <Settings 
            className="w-4 h-4 group-hover:rotate-45 transition-transform" 
            style={{ color: theme.accentColor || '#FDB813' }} 
          />
          <span>Panel de Control</span>
        </button>
      )}

      {/* Employee Floating Quick Access Button to Return to Hub */}
      {userSession?.role === 'employee' && (viewMode === 'catalog' || viewMode === 'landing' || viewMode === 'product_detail') && (
        <button
          id="btn-employee-floating-hub"
          type="button"
          onClick={() => setViewMode('hub')}
          className="fixed bottom-6 left-6 z-40 px-4 py-2.5 rounded-xs bg-[#18231C] text-[#F5F2EC] border-2 shadow-2xl hover:bg-black transition-all flex items-center gap-2 text-xs font-bold uppercase tracking-wider group cursor-pointer"
          style={{ borderColor: theme.accentColor || '#FDB813' }}
          title="Volver al Menú Principal / Hub"
        >
          <Compass 
            className="w-4 h-4 group-hover:rotate-45 transition-transform" 
            style={{ color: theme.accentColor || '#FDB813' }} 
          />
          <span>Volver al Hub</span>
        </button>
      )}

      {/* Floating WhatsApp Contact Button (public storefront / client views only) */}
      {!(viewMode === 'hub' || viewMode === 'crm' || viewMode === 'rrhh' || viewMode === 'costs' || viewMode === 'finance' || viewMode === 'accounting' || viewMode === 'sales' || viewMode === 'pricing' || viewMode === 'contacts' || viewMode === 'dashboards' || viewMode === 'admin') && (
        <a
          href={`https://wa.me/5492615276713?text=Hola%20Pampero%20Gran%20Mendoza,%20quisiera%20hacer%20una%20consulta%20directa%20sobre%20su%20cat%C3%A1logo.`}
          target="_blank"
          rel="noreferrer"
          className="fixed bottom-5 right-5 z-40 w-13 h-13 rounded-full bg-[#25D366] hover:bg-[#20ba59] text-white flex items-center justify-center shadow-lg hover:scale-105 transition-all"
          title="Consultar por WhatsApp a Pampero Gran Mendoza"
        >
          <MessageCircle className="w-7 h-7 fill-current" />
        </a>
      )}

      {/* Lazy Modals: solo se montan y descargan cuando se abren */}
      <Suspense fallback={null}>
        {isCartOpen && (
          <QuoteDrawer
            isOpen={isCartOpen}
            onClose={() => setIsCartOpen(false)}
            items={cart}
            onUpdateQuantity={handleUpdateCartQuantity}
            onRemoveItem={handleRemoveFromCart}
            onClear={handleClearCart}
            userSession={userSession}
            theme={theme}
            coupons={coupons}
            volumeDiscounts={volumeDiscounts}
            onUpdateCartItem={handleUpdateCartItem}
          />
        )}

        {isProfileOpen && (
          <UserProfileModal
            isOpen={isProfileOpen}
            onClose={() => setIsProfileOpen(false)}
            userSession={userSession}
            onUpdateSession={(updatedSession) => {
              setUserSession(updatedSession);
            }}
            theme={theme}
            onOpenChat={openChatModal}
          />
        )}

        {userSession && isChatOpen && (
          <InternalChatModal
            isOpen={isChatOpen}
            onClose={() => setIsChatOpen(false)}
            userSession={userSession}
            threads={visibleChatThreads}
            initialThreadId={chatInitialThreadId}
            theme={theme}
          />
        )}
      </Suspense>

      {/* Branch Collaborator Password Verification & 2-min Idle Lock */}
      <BranchOperatorAuthModal userSession={userSession} />

      {/* Global Quick Task Modal accessible from any internal module sidebar */}
      <GlobalQuickTaskModal
        userSession={userSession}
        branches={branches}
        onGoToTasks={() => {
          setCrmActiveTab('tasks');
          setViewMode('crm');
        }}
      />

      {/* Aviso de conectividad sin conexión (PWA) */}
      <OfflineIndicator />

    </div>
    </ContextualHelpProvider>
    </VisualEditorProvider>
    </AppErrorBoundary>
  );
}

