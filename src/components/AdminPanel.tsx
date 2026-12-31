import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Product, 
  Promotion, 
  ThemeConfig, 
  BranchLocation,
  MainCategory,
  DiscountCoupon,
  UserSession,
  LookbookItem,
  CategoryHierarchyItem,
  QuantityDiscountRule,
  SpecialSizeRange
} from '../types';
import { CATEGORY_HIERARCHY } from '../data/categories';
import { AdminThemeTab } from './admin/AdminThemeTab';
import { AdminSiteTextsTab } from './admin/AdminSiteTextsTab';
import { AdminLookbookTab } from './admin/AdminLookbookTab';
import { AdminPromosTab } from './admin/AdminPromosTab';
import { AdminMassImagesTab } from './admin/AdminMassImagesTab';
import { AdminPricesTab } from './admin/AdminPricesTab';
import { AdminCategoriesTab } from './admin/AdminCategoriesTab';
import { AdminCouponsTab } from './admin/AdminCouponsTab';
import { AdminUsersTab } from './admin/AdminUsersTab';
import { AdminSecurityTab } from './admin/AdminSecurityTab';
import { AdminAnalyticsTab } from './admin/AdminAnalyticsTab';
import { AdminVariantsTab } from './admin/AdminVariantsTab';
import { AdminSizingPortalConfigTab } from './admin/AdminSizingPortalConfigTab';
import { AdminUniformSimulatorConfigTab } from './admin/AdminUniformSimulatorConfigTab';
import { AdminQuotesTab } from './admin/AdminQuotesTab';
import { AdminBulkExcelImportModal } from './admin/AdminBulkExcelImportModal';
import { AdminNotificationsTab } from './admin/AdminNotificationsTab';
import { AdminPermissionsTab } from './admin/AdminPermissionsTab';
import { AdminKanbanConfigTab } from './admin/AdminKanbanConfigTab';
import { AdminCostCategoriesTab } from './admin/AdminCostCategoriesTab';
import { AdminAuditLogsTab } from './admin/AdminAuditLogsTab';
import { AdminCalendarTab } from './admin/AdminCalendarTab';
import { AdminRRHHTab } from './admin/AdminRRHHTab';
import { AdminSalesStudioTab } from './admin/AdminSalesStudioTab';
import { AdminDataResetTab } from './admin/AdminDataResetTab';
import { ProductImageBgModal } from './admin/ProductImageBgModal';
import { SystemUpdatesModal } from './SystemUpdatesModal';
import { filterAdminSidebarCategories } from '../utils/adminSidebarSearch';
import { getEmployeePanelTabs } from '../utils/permissions';
import { resolveHeadquartersBranch, setHeadquartersBranch } from '../utils/headquartersHelpers';
import {
  getUpcomingBranchHoursChange,
  parseBranchOpeningHours,
  upsertBranchOpeningHoursHistory,
} from '../utils/rrhhBranches';
import { compressImage } from '../utils/imageCompressor';
import { parseImageFileName } from '../utils/imageNamingParser';
import { fetchImageUrlAsFile } from '../utils/productBackgroundRemover';
import { getSavedColorCodes, colorMatchesToken, resolveColorDef } from '../utils/colorUtils';
import {
  parseSpecialSizesString,
  resolveSpecialRangeSizes,
  inferDefaultRangeForSuffix,
  normalizeSpecialSuffix,
} from '../utils/sizeUtils';
import { PamperoLogo } from './PamperoLogo';
import { isColorDark } from '../context/ThemeContext';
import { applyOrderedFilter } from '../utils/customOrderHelpers';
import { CustomActionButtonsBar } from './CustomActionButtonsBar';
import { saveCatalogBackup } from '../utils/backupManager';
import { doc, deleteDoc } from 'firebase/firestore';
import { 
  db, 
  getFirebaseDb, 
  saveSingleFirestoreProduct, 
  deleteFirestoreProductDoc, 
  isFirebaseReady, 
  uploadImageToStorage,
  formatStorageErrorMessage,
  saveFirestoreBranches,
  deleteFirestoreBranch,
  syncRRHHLegajosWithBranches,
  recordAuditLog,
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
  isMasterAdminSession,
} from '../services/firebase';
import { 
  Palette, 
  Tag, 
  Package, 
  FileSpreadsheet, 
  Building2, 
  X, 
  Plus, 
  Trash2, 
  Edit3, 
  Save, 
  Check, 
  Search, 
  Ticket, 
  Images,
  ImageOff,
  MapPin,
  Clock,
  Phone,
  Users,
  ShieldCheck,
  BarChart3,
  ExternalLink,
  MessageCircle,
  Layers,
  ShoppingBag,
  UserCheck,
  Upload,
  ArrowLeft,
  ArrowRight,
  Star,
  Sparkles,
  FolderTree,
  Sliders,
  Scale,
  Percent,
  EyeOff,
  AlertTriangle,
  AlertCircle,
  Bell,
  Shirt,
  Receipt,
  DollarSign,
  ChevronRight,
  Menu,
  FileText,
  Type,
  Loader2,
  Calendar,
  History,
  PanelLeftClose,
  PanelLeftOpen,
  Calculator,
  Truck,
  CreditCard,
  BookOpen,
  FileSearch,
} from 'lucide-react';
import { AdminClosingAuditorTab } from './admin/AdminClosingAuditorTab';
import { AdminPricingFormulasTab } from './admin/AdminPricingFormulasTab';
import { AdminSupplierCostProfilesTab } from './admin/AdminSupplierCostProfilesTab';
import { AdminFinanceGatewaysTab } from './admin/AdminFinanceGatewaysTab';
import { AdminAccountingConfigTab } from './admin/AdminAccountingConfigTab';
import { QuickTaskSidebarButton, useVisualEditor } from './shared/VisualEditorContext';
import { InternalHeaderActions } from './shared/InternalHeaderActions';
import { EditableSidebarNavGroup, SidebarNavItemConfig } from './shared/EditableSidebarNav';

export type AdminTabKey = 
  | 'promos' 
  | 'calendar'
  | 'mass_images' 
  | 'prices' 
  | 'pricing_formulas'
  | 'categories'
  | 'coupons' 
  | 'theme' 
  | 'site_texts'
  | 'lookbook'
  | 'products' 
  | 'variants' 
  | 'branches' 
  | 'rrhh_admin'
  | 'quotes' 
  | 'users' 
  | 'permissions'
  | 'kanban_config'
  | 'sales_studio'
  | 'closing_auditor'
  | 'cost_categories'
  | 'supplier_cost_profiles'
  | 'finance_gateways'
  | 'accounting_chart'
  | 'sizing_portal'
  | 'uniform_simulator'
  | 'notifications'
  | 'security' 
  | 'data_reset'
  | 'analytics'
  | 'audit_logs';

interface AdminPanelProps {
  isOpen?: boolean;
  onClose: () => void;
  products: Product[];
  onUpdateProducts: (newProducts: Product[]) => void;
  onDeleteProduct?: (id: string) => void;
  promotions: Promotion[];
  onUpdatePromotions: (newPromos: Promotion[]) => void;
  setPromotions?: React.Dispatch<React.SetStateAction<Promotion[]>>;
  theme: ThemeConfig;
  onUpdateTheme: (newTheme: ThemeConfig) => void;
  branches: BranchLocation[];
  onUpdateBranches: (newBranches: BranchLocation[]) => void;
  coupons?: DiscountCoupon[];
  onUpdateCoupons: (coupons: DiscountCoupon[]) => void;
  lookbook?: LookbookItem[];
  onUpdateLookbook?: (newLookbook: LookbookItem[]) => Promise<void> | void;
  onSelectPromoFilter?: (promo: Promotion) => void;
  userSession?: UserSession | null;
  categories?: CategoryHierarchyItem[];
  onUpdateCategories?: (newCats: CategoryHierarchyItem[]) => void;
  volumeDiscounts?: QuantityDiscountRule[];
  onUpdateVolumeDiscounts?: (newRules: QuantityDiscountRule[]) => void;
  initialTab?: AdminTabKey;
  onOpenPricingModule?: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({
  isOpen = true,
  onClose,
  products,
  onUpdateProducts,
  onDeleteProduct,
  promotions,
  onUpdatePromotions,
  setPromotions,
  theme,
  onUpdateTheme,
  branches,
  onUpdateBranches,
  coupons = [],
  onUpdateCoupons,
  lookbook = [],
  onUpdateLookbook,
  onSelectPromoFilter = () => {},
  userSession,
  categories = [],
  onUpdateCategories = () => {},
  volumeDiscounts = [],
  onUpdateVolumeDiscounts = () => {},
  initialTab: requestedInitialTab,
  onOpenPricingModule,
}) => {
  const isEmployee = userSession?.role === 'employee';
  const [liveEmployeesTick, setLiveEmployeesTick] = useState(0);
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const adminSidebarOv = getElementOverride('admin.sidebar');
  const adminHeaderOv = getElementOverride('admin.header');

  const isMasterOwner = isMasterAdminSession(userSession);

  useEffect(() => {
    if (isMasterOwner) return;
    if (isEmployee) {
      const unsub = subscribeToFirestoreEmployees(() => {
        setLiveEmployeesTick((t) => t + 1);
      });
      return () => unsub();
    }
    if (userSession?.role === 'admin') {
      const unsub = subscribeToFirestoreUsers(() => {
        setLiveEmployeesTick((t) => t + 1);
      });
      return () => unsub();
    }
    return undefined;
  }, [isEmployee, isMasterOwner, userSession?.role]);

  const allowedPanelTabs: string[] = React.useMemo(() => {
    void liveEmployeesTick;
    return getEmployeePanelTabs(userSession);
  }, [userSession, liveEmployeesTick]);

  const isTabVisible = React.useCallback(
    (tabKey: AdminTabKey) => {
      if (tabKey === 'data_reset' || tabKey === 'security') return isMasterOwner;
      if (isMasterOwner) return true;
      return allowedPanelTabs.includes(tabKey);
    },
    [allowedPanelTabs, isMasterOwner]
  );

  const defaultTab: AdminTabKey = isMasterOwner
    ? 'promos'
    : ((allowedPanelTabs[0] as AdminTabKey) || 'products');

  const resolvedStartTab: AdminTabKey =
    requestedInitialTab &&
    ((requestedInitialTab !== 'data_reset' && requestedInitialTab !== 'security') || isMasterOwner) &&
    (isMasterOwner || allowedPanelTabs.includes(requestedInitialTab))
      ? requestedInitialTab
      : defaultTab;

  const [activeTab, setActiveTab] = useState<AdminTabKey>(resolvedStartTab);
  const [savedNotice, setSavedNotice] = useState(false);
  const [isSidebarSearchOpen, setIsSidebarSearchOpen] = useState(false);
  const [sidebarSearchQuery, setSidebarSearchQuery] = useState('');
  const [isUpdatesModalOpen, setIsUpdatesModalOpen] = useState(false);
  const sidebarSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isSidebarSearchOpen) {
      window.setTimeout(() => sidebarSearchInputRef.current?.focus(), 40);
    }
  }, [isSidebarSearchOpen]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsDesktopSidebarCollapsed(false);
        setIsSidebarSearchOpen(true);
        window.setTimeout(() => sidebarSearchInputRef.current?.focus(), 40);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (requestedInitialTab && isTabVisible(requestedInitialTab)) {
      setActiveTab(requestedInitialTab);
    }
  }, [requestedInitialTab, isTabVisible]);

  useEffect(() => {
    if (!isMasterOwner && allowedPanelTabs.length > 0 && !isTabVisible(activeTab)) {
      const firstAllowed = allowedPanelTabs[0] as AdminTabKey;
      if (firstAllowed && firstAllowed !== activeTab) {
        setActiveTab(firstAllowed);
      }
    }
  }, [isMasterOwner, allowedPanelTabs, isTabVisible, activeTab]);

  const currentHierarchy: CategoryHierarchyItem[] = (categories && categories.length > 0) ? categories : CATEGORY_HIERARCHY;

  // Products Tab internal state
  const [productSearch, setProductSearch] = useState('');
  const [isCreatingProduct, setIsCreatingProduct] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [standardSizesInput, setStandardSizesInput] = useState('38, 40, 42, 44, 46, 48');
  const [firebaseErrorNotice, setFirebaseErrorNotice] = useState<string | null>(null);
  const [isSavingProduct, setIsSavingProduct] = useState(false);
  const [newPhotoUrl, setNewPhotoUrl] = useState('');
  const [newPhotoUrlMen, setNewPhotoUrlMen] = useState('');
  const [newPhotoUrlWomen, setNewPhotoUrlWomen] = useState('');
  const [newRangeForm, setNewRangeForm] = useState<{
    suffix: string;
    sizeRangeLabel: string;
    sizes: string;
    price: number | '';
    corporatePrice: number | '';
  }>({
    suffix: '-1',
    sizeRangeLabel: 'Talles 50 al 58',
    sizes: '50, 52, 54, 56, 58',
    price: '',
    corporatePrice: '',
  });
  const [productForm, setProductForm] = useState<Partial<Product>>({
    code: '',
    name: '',
    category: 'Hombre',
    section: 'Urbano',
    subCategory: 'Abrigos',
    description: '',
    features: ['Calidad Pampero Garantizada', '100% Algodón Reforzado'],
    price: 55000,
    corporatePrice: 46000,
    discountPercentage: 0,
    promotionTag: '',
    isUnisex: false,
    isCorporateOnly: false,
    specialSizeRanges: [],
    image: 'https://images.unsplash.com/photo-1544923246-77307dd654cb?auto=format&fit=crop&w=800&q=80',
    images: ['https://images.unsplash.com/photo-1544923246-77307dd654cb?auto=format&fit=crop&w=800&q=80'],
    imagesMen: [],
    imagesWomen: [],
    availableColors: [],
    availableSizes: [],
    standardSizes: '38, 40, 42, 44, 46, 48',
    inStock: true,
  });

  const [activePhotoGalleryTab, setActivePhotoGalleryTab] = useState<'general' | 'men' | 'women'>('general');
  const [isUploadingPhotos, setIsUploadingPhotos] = useState(false);
  const [photoUploadError, setPhotoUploadError] = useState<string | null>(null);
  const [isPreparingExistingBg, setIsPreparingExistingBg] = useState<string | null>(null);
  const [pendingBgRemoval, setPendingBgRemoval] = useState<{
    files: File[];
    scope: 'general' | 'men' | 'women' | 'auto';
    replaceUrl?: string;
  } | null>(null);

  // Obtener el color asignado actualmente a una URL en productForm.imagesByColor
  const getAssignedColorForUrl = (url: string): string => {
    const map = productForm.imagesByColor || {};
    for (const [colKey, colUrl] of Object.entries(map)) {
      if (colUrl === url) return colKey;
    }
    return '';
  };

  // Asignar o desasignar un color específico a una foto de la galería
  const handleAssignColorToPhotoUrl = (url: string, colorKey: string) => {
    setProductForm((prev) => {
      const nextByColor: Record<string, string> = { ...(prev.imagesByColor || {}) };
      for (const [k, v] of Object.entries(nextByColor)) {
        if (v === url) delete nextByColor[k];
      }
      if (colorKey) {
        nextByColor[colorKey] = url;
      }
      const prevColors = Array.isArray(prev.availableColors) ? [...prev.availableColors] : [];
      if (colorKey && !prevColors.some((c) => colorMatchesToken(c, colorKey))) {
        prevColors.push(colorKey);
      }
      return {
        ...prev,
        imagesByColor: nextByColor,
        availableColors: prevColors,
      };
    });
  };

  // Preparar una foto YA CARGADA para quitarle el fondo con vista previa en blanco
  const handleRemoveBgFromExistingPhoto = async (imgUrl: string) => {
    if (!imgUrl || isPreparingExistingBg) return;
    setIsPreparingExistingBg(imgUrl);
    setPhotoUploadError(null);
    try {
      const skuName = (productForm.code || editingProduct?.code || 'producto').trim();
      const file = await fetchImageUrlAsFile(imgUrl, `${skuName}.jpg`);
      setPendingBgRemoval({
        files: [file],
        scope: activePhotoGalleryTab,
        replaceUrl: imgUrl,
      });
    } catch (err: any) {
      setPhotoUploadError(
        `No se pudo cargar la foto existente para quitar el fondo: ${err?.message || 'Error de red'}`
      );
    } finally {
      setIsPreparingExistingBg(null);
    }
  };

  // Reemplazar la URL de una foto ya cargada por su nueva versión sin fondo (fondo blanco)
  const handleReplaceExistingPhotoWithFile = async (oldUrl: string, newFile: File) => {
    setIsUploadingPhotos(true);
    setPhotoUploadError(null);
    const targetSku = (productForm.code || (editingProduct ? editingProduct.code : '') || 'producto').trim();
    const skuPrefix = targetSku.replace(/[^a-zA-Z0-9_-]/g, '_');

    try {
      const newPublicUrl = await uploadImageToStorage(newFile, `products/${skuPrefix}`);
      const swap = (arr?: string[]) => (Array.isArray(arr) ? arr.map((u) => (u === oldUrl ? newPublicUrl : u)) : []);
      const updatedGeneral = swap(productForm.images);
      const updatedMen = swap(productForm.imagesMen);
      const updatedWomen = swap(productForm.imagesWomen);
      const updatedByColor: Record<string, string> = { ...(productForm.imagesByColor || {}) };
      for (const [k, v] of Object.entries(updatedByColor)) {
        if (v === oldUrl) updatedByColor[k] = newPublicUrl;
      }
      const nextPrimary =
        productForm.image === oldUrl
          ? newPublicUrl
          : productForm.image || updatedGeneral[0] || updatedMen[0] || updatedWomen[0] || '';

      setProductForm((prev) => ({
        ...prev,
        image: nextPrimary,
        images: updatedGeneral,
        imagesMen: updatedMen,
        imagesWomen: updatedWomen,
        imagesByColor: updatedByColor,
      }));

      if (editingProduct || (productForm.code && productForm.name)) {
        const productSku = (editingProduct?.code || productForm.code || editingProduct?.id || targetSku).trim();
        const updatedProduct: Product = {
          ...(editingProduct || (productForm as Product)),
          ...productForm,
          id: productSku,
          code: productSku,
          image: nextPrimary,
          images: updatedGeneral,
          imagesMen: updatedMen,
          imagesWomen: updatedWomen,
          imagesByColor: updatedByColor,
        };
        const saveRes = await saveSingleFirestoreProduct(updatedProduct);
        if (!saveRes.success) {
          setPhotoUploadError(`Foto reemplazada en Storage, pero Firestore notificó: ${saveRes.error}`);
        } else {
          const updatedCatalog = products.map((p) =>
            p.code === productSku || p.id === productSku ? updatedProduct : p
          );
          onUpdateProducts(updatedCatalog);
          triggerSaveNotice();
        }
      }
    } catch (err: any) {
      setPhotoUploadError(err?.message || formatStorageErrorMessage(err) || 'Error reemplazando la foto.');
    } finally {
      setIsUploadingPhotos(false);
    }
  };

  // Multi-photo upload processor: Subida directa a Firebase Storage (uploadBytes/getDownloadURL)
  // Actualización automática del documento en Cloud Firestore con try/catch robusto
  const handleUploadPhotos = async (
    filesList: FileList | File[],
    targetScope: 'general' | 'men' | 'women' | 'auto' = 'auto'
  ) => {
    if (!filesList || filesList.length === 0) return;
    setIsUploadingPhotos(true);
    setPhotoUploadError(null);

    const files = Array.from(filesList);
    const newGeneral: string[] = [];
    const newMen: string[] = [];
    const newWomen: string[] = [];
    const nextImagesByColor: Record<string, string> = { ...(productForm.imagesByColor || {}) };
    const nextAvailableColors: string[] = Array.isArray(productForm.availableColors) ? [...productForm.availableColors] : [];
    const targetSku = (productForm.code || (editingProduct ? editingProduct.code : '') || 'producto').trim();
    const skuPrefix = targetSku.replace(/[^a-zA-Z0-9_-]/g, '_');

    try {
      for (const file of files) {
        try {
          // Subida DIRECTA a Firebase Storage usando uploadBytes y getDownloadURL
          const publicUrl = await uploadImageToStorage(file, `products/${skuPrefix}`);

          const parsed = parseImageFileName(file.name);
          if (parsed.colorCode) {
            if (!nextImagesByColor[parsed.colorCode]) {
              nextImagesByColor[parsed.colorCode] = publicUrl;
            }
            const resolved = resolveColorDef(parsed.colorCode);
            if (!nextAvailableColors.some((c) => colorMatchesToken(c, parsed.colorCode!))) {
              nextAvailableColors.push(resolved.name || parsed.colorCode);
            }
            // También sincronizar con el nombre del color existente en availableColors si ya estaba cargado
            const matchingExistingColor = nextAvailableColors.find((c) => colorMatchesToken(c, parsed.colorCode!));
            if (matchingExistingColor && !nextImagesByColor[matchingExistingColor]) {
              nextImagesByColor[matchingExistingColor] = publicUrl;
            }
          }

          let determined = targetScope;

          if (determined === 'auto') {
            if (parsed.gender === 'Mujer') {
              determined = 'women';
            } else if (parsed.gender === 'Hombre') {
              determined = 'men';
            } else {
              determined = activePhotoGalleryTab;
            }
          }

          if (determined === 'women') {
            newWomen.push(publicUrl);
          } else if (determined === 'men') {
            newMen.push(publicUrl);
          } else {
            newGeneral.push(publicUrl);
          }
        } catch (fileErr: any) {
          console.error('[CARGA FOTO] Error al procesar archivo:', file.name, fileErr);
          const detailedMsg = formatStorageErrorMessage(fileErr);
          throw new Error(`Error al subir la imagen "${file.name}" a Firebase Storage: ${detailedMsg}`);
        }
      }

      // Preparar nuevos arreglos de fotos
      const updatedGeneral = [...(productForm.images || (productForm.image ? [productForm.image] : [])), ...newGeneral];
      const updatedMen = [...(productForm.imagesMen || []), ...newMen];
      const updatedWomen = [...(productForm.imagesWomen || []), ...newWomen];
      const primary = productForm.image || updatedGeneral[0] || updatedMen[0] || updatedWomen[0] || '';

      // 1. Actualizar estado local del formulario
      setProductForm((prev) => ({
        ...prev,
        image: primary,
        images: updatedGeneral,
        imagesMen: updatedMen,
        imagesWomen: updatedWomen,
        imagesByColor: nextImagesByColor,
        availableColors: nextAvailableColors,
      }));

      // 2. Si es un producto existente o con SKU, actualizar automáticamente el documento en Cloud Firestore
      if (editingProduct || (productForm.code && productForm.name)) {
        const productSku = (editingProduct?.code || productForm.code || editingProduct?.id || targetSku).trim();
        const updatedProduct: Product = {
          ...(editingProduct || (productForm as Product)),
          ...productForm,
          id: productSku,
          code: productSku,
          image: primary,
          images: updatedGeneral,
          imagesMen: updatedMen,
          imagesWomen: updatedWomen,
          imagesByColor: nextImagesByColor,
          availableColors: nextAvailableColors,
        };

        const saveRes = await saveSingleFirestoreProduct(updatedProduct);
        if (!saveRes.success) {
          console.error('[FIRESTORE ERROR] No se pudo guardar foto en Firestore:', saveRes.error);
          setPhotoUploadError(`Imagen subida a Storage, pero Firestore notificó: ${saveRes.error}`);
        } else {
          // Sincronizar catálogo visual en memoria
          const updatedCatalog = products.map((p) =>
            p.code === productSku || p.id === productSku ? updatedProduct : p
          );
          onUpdateProducts(updatedCatalog);
          triggerSaveNotice();
        }
      }
    } catch (err: any) {
      console.error('[CARGA FOTOS PRODUCTO ERROR]:', err);
      const errorMsg = err?.message || formatStorageErrorMessage(err) || 'Error al subir las imágenes a Firebase Storage.';
      setPhotoUploadError(errorMsg);
    } finally {
      // Garantizar siempre que el loading se detenga para no congelar la pantalla
      setIsUploadingPhotos(false);
    }
  };

  // Branches Tab internal state
  const [isCreatingBranch, setIsCreatingBranch] = useState(false);
  const [editingBranch, setEditingBranch] = useState<BranchLocation | null>(null);
  const getTodayLocalIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
  };
  const getNextMonthFirstIso = () => {
    const d = new Date();
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
    return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`;
  };
  const [branchHoursEffectiveFrom, setBranchHoursEffectiveFrom] = useState<string>(() =>
    getTodayLocalIso()
  );
  const [branchForm, setBranchForm] = useState<Partial<BranchLocation>>({
    name: '',
    address: '',
    city: 'Gran Mendoza',
    phone: '',
    whatsappNumber: '',
    openingHours: 'Lunes a Viernes de 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30',
    mapUrl: '',
    isPrimary: false,
  });

  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  if (!isOpen) return null;

  const triggerSaveNotice = () => {
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  // Helper to normalize category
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

  // Product Handlers
  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.name?.trim()) return;

    const sku = (productForm.code || (editingProduct ? editingProduct.code : '') || '').trim();
    if (!sku) {
      setFirebaseErrorNotice('El código o SKU del producto es obligatorio.');
      return;
    }

    // Regla: si se clasifica en Venta Corporativa o se marca explícitamente como exclusivo corporativo
    const isCorp = Boolean(productForm.isCorporateOnly) || productForm.category === 'Venta Corporativa';

    const cleanCategory = sanitizeCategory(productForm.category);
    const cleanSection = (productForm.section || '').trim();
    const cleanSubCategory = (productForm.subCategory || '').trim();

    // Talles Estándar: permitir texto con letras, números, comas y espacios
    const parsedSizes = standardSizesInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const cleanSizes = parsedSizes.length > 0 
      ? parsedSizes 
      : (standardSizesInput.trim() ? [standardSizesInput.trim()] : ['Único']);

    // Fotos duales para productos Unisex y galerías Hombre/Mujer
    const imagesMen = Array.isArray(productForm.imagesMen) ? productForm.imagesMen.filter(Boolean) : [];
    const imagesWomen = Array.isArray(productForm.imagesWomen) ? productForm.imagesWomen.filter(Boolean) : [];
    const isUnisex = Boolean(productForm.isUnisex || (imagesMen.length > 0 && imagesWomen.length > 0));

    // Consolidar fotos generales respetando estrictamente las fotos eliminadas por el usuario
    const rawImages = Array.isArray(productForm.images) ? productForm.images.filter(Boolean) : [];
    const hasAnyPhoto = rawImages.length > 0 || imagesMen.length > 0 || imagesWomen.length > 0;
    const primaryImage = hasAnyPhoto
      ? (rawImages[0] || imagesMen[0] || imagesWomen[0] || '')
      : '';

    setIsSavingProduct(true);
    setFirebaseErrorNotice(null);

    try {
      const prodToSave: Product = editingProduct
        ? {
            ...editingProduct,
            ...productForm,
            id: sku || editingProduct.id,
            code: sku || editingProduct.code,
            category: cleanCategory,
            section: cleanSection,
            subCategory: cleanSubCategory,
            isUnisex,
            isCorporateOnly: isCorp,
            specialSizeRanges: Array.isArray(productForm.specialSizeRanges) ? productForm.specialSizeRanges : [],
            availableSizes: cleanSizes,
            standardSizes: standardSizesInput.trim(),
            images: rawImages,
            image: primaryImage,
            imagesMen,
            imagesWomen,
            imagesByColor: productForm.imagesByColor || {},
            inStock: productForm.inStock !== false,
          }
        : {
            id: sku,
            code: sku,
            name: (productForm.name || '').trim(),
            category: cleanCategory,
            section: cleanSection,
            subCategory: cleanSubCategory,
            description: productForm.description || '',
            features: productForm.features || ['Resistente', 'Pampero Oficial'],
            price: Number(productForm.price) || 0,
            corporatePrice: Number(productForm.corporatePrice) || Math.round((Number(productForm.price) || 0) * 0.85),
            discountPercentage: Number(productForm.discountPercentage) || 0,
            promotionTag: productForm.promotionTag || '',
            isUnisex,
            isCorporateOnly: isCorp,
            specialSizeRanges: Array.isArray(productForm.specialSizeRanges) ? productForm.specialSizeRanges : [],
            image: primaryImage,
            images: rawImages,
            imagesMen,
            imagesWomen,
            imagesByColor: productForm.imagesByColor || {},
            availableColors: productForm.availableColors || [],
            availableSizes: cleanSizes,
            standardSizes: standardSizesInput.trim(),
            inStock: productForm.inStock !== false,
          };

      // 1. Guardado en Cloud Firestore si está listo
      if (isFirebaseReady()) {
        const fireResult = await saveSingleFirestoreProduct(prodToSave);
        if (!fireResult.success) {
          console.warn('[FIREBASE WARNING AL GUARDAR PRODUCTO]:', fireResult.error);
        }
      }

      // 2. Guardado en servidor central Express /api/products
      try {
        await fetch('/api/products', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ product: prodToSave }),
        });
      } catch (srvErr) {
        console.warn('[SERVER SYNC] Fallback save product:', srvErr);
      }

      // 3. Actualizar estado local y backup
      const updatedList = editingProduct
        ? products.map((p) => (p.id === editingProduct.id ? prodToSave : p))
        : [prodToSave, ...products];

      onUpdateProducts(updatedList);
      saveCatalogBackup(updatedList);

      recordAuditLog({
        module: 'Catálogo de Productos',
        action: editingProduct ? 'Editar Producto' : 'Crear Producto',
        details: `${editingProduct ? 'Modificó' : 'Creó'} producto "${prodToSave.name}" (SKU: ${prodToSave.code}, Categoría: ${prodToSave.category})`,
        metadata: { productId: prodToSave.id, code: prodToSave.code }
      });

      setEditingProduct(null);
      setIsCreatingProduct(false);
      setFirebaseErrorNotice(null);
      triggerSaveNotice();
    } catch (err: any) {
      console.error('[ERROR CRÍTICO AL GUARDAR PRODUCTO]:', err);
      setFirebaseErrorNotice(`Error inesperado: ${err?.message || String(err)}`);
    } finally {
      setIsSavingProduct(false);
    }
  };

  const handleToggleProductStock = (productId: string, currentStock: boolean) => {
    const updated = products.map((p) =>
      p.id === productId ? { ...p, inStock: !currentStock } : p
    );
    const targetProd = products.find((p) => p.id === productId);
    onUpdateProducts(updated);
    saveCatalogBackup(updated);
    recordAuditLog({
      module: 'Catálogo de Productos',
      action: 'Cambio de Stock',
      details: `Stock de "${targetProd?.name || productId}" cambiado a ${!currentStock ? 'Disponible' : 'Agotado'}`,
      metadata: { productId, inStock: !currentStock }
    });
    triggerSaveNotice();
  };

  const handleDeleteProduct = async (id: string, code?: string, name?: string) => {
    let confirmed = true;
    try {
      confirmed = confirm('¿Desea eliminar este producto del catálogo?');
    } catch {
      confirmed = true;
    }
    if (!confirmed) return;

    const targetId = String(id || '').trim();
    const targetCode = String(code || '').trim();
    const targetName = String(name || '').trim();

    // Función que fuerza la eliminación del producto del estado local de React (UI)
    const forceLocalRemoval = () => {
      const remainingProducts = products.filter((p) => {
        const pId = String(p.id || '').trim();
        const pCode = String(p.code || '').trim();
        const pName = String(p.name || '').trim();
        if (id && (p.id === id || pId === id || pId === targetId)) return false;
        if (targetId && (pId === targetId || pCode === targetId || pName === targetId)) return false;
        if (code && (p.code === code || pCode === code)) return false;
        if (targetCode && (pCode === targetCode || pId === targetCode || pName === targetCode)) return false;
        if (targetName && pName === targetName && !pId && !pCode) return false;
        return true;
      });
      onUpdateProducts(remainingProducts);
      saveCatalogBackup(remainingProducts);
      recordAuditLog({
        module: 'Catálogo de Productos',
        action: 'Eliminar Producto',
        details: `Eliminó producto "${targetName || targetCode || targetId}" (ID: ${targetId})`,
        metadata: { productId: targetId, code: targetCode }
      });
      if (onDeleteProduct) {
        onDeleteProduct(id || targetId || targetCode);
      }
      triggerSaveNotice();
    };

    try {
      const firestoreDb = db || getFirebaseDb();
      if (firestoreDb && (targetId || targetCode)) {
        await Promise.allSettled([
          targetId ? deleteDoc(doc(firestoreDb, 'productos', targetId)) : Promise.resolve(),
          targetId ? deleteDoc(doc(firestoreDb, 'products', targetId)) : Promise.resolve(),
          targetCode && targetCode !== targetId ? deleteDoc(doc(firestoreDb, 'productos', targetCode)) : Promise.resolve(),
          targetCode && targetCode !== targetId ? deleteDoc(doc(firestoreDb, 'products', targetCode)) : Promise.resolve(),
        ]);
        console.log(`[FIREBASE] Producto eliminado de colecciones productos y products: ${targetId || targetCode}`);
      }
    } catch (error) {
      console.warn('[FIREBASE] Error al eliminar documento en Firestore:', error);
    } finally {
      forceLocalRemoval();
    }
  };

  // Branch Handlers
  const handleSaveBranch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchForm.name?.trim()) return;

    const cleanOpeningHours =
      branchForm.openingHours?.trim() ||
      branchForm.hours?.trim() ||
      'Lunes a Viernes de 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30';
    const todayIso = getTodayLocalIso();
    const effectiveFrom =
      branchHoursEffectiveFrom && /^\d{4}-\d{2}-\d{2}$/.test(branchHoursEffectiveFrom)
        ? branchHoursEffectiveFrom
        : todayIso;

    let updated: BranchLocation[];
    if (editingBranch) {
      updated = branches.map((b) => {
        if (b.id !== editingBranch.id) return b;
        const prevHours = (b.openingHours || b.hours || '').trim();
        const mergedBase: BranchLocation = {
          ...b,
          ...branchForm,
          // Preservar openingHours previos antes de aplicar historial con fecha de vigencia
          openingHours: prevHours || cleanOpeningHours,
          hours: prevHours || cleanOpeningHours,
        };
        if (cleanOpeningHours !== prevHours || effectiveFrom > todayIso) {
          return upsertBranchOpeningHoursHistory(
            mergedBase,
            cleanOpeningHours,
            effectiveFrom,
            todayIso
          );
        }
        return {
          ...mergedBase,
          openingHours: cleanOpeningHours,
          hours: cleanOpeningHours,
        };
      });
    } else {
      const newBranch: BranchLocation = {
        id: 'branch-' + Date.now(),
        name: branchForm.name.trim(),
        address: branchForm.address?.trim() || '',
        city: branchForm.city?.trim() || 'Gran Mendoza',
        phone: branchForm.phone?.trim() || '',
        whatsappNumber: branchForm.whatsappNumber?.trim() || '',
        openingHours: cleanOpeningHours,
        hours: cleanOpeningHours,
        openingHoursHistory: [
          {
            id: `bh-${effectiveFrom}`,
            effectiveFrom,
            openingHours: cleanOpeningHours,
            updatedAt: new Date().toISOString(),
          },
        ],
        mapUrl: branchForm.mapUrl?.trim() || '',
        isPrimary: Boolean(branchForm.isPrimary),
      };
      updated = [...branches, newBranch];
    }

    // Garantizar exclusividad mutua de Casa Central si se marcó isPrimary
    if (branchForm.isPrimary) {
      const targetId = editingBranch ? editingBranch.id : updated[updated.length - 1]?.id;
      if (targetId) {
        updated = setHeadquartersBranch(updated, targetId);
      }
    }

    onUpdateBranches(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('pampero_catalog_branches', JSON.stringify(updated));
    }
    // Sincronización directa en Cloud Firestore (colección 'branches' y store_config)
    saveFirestoreBranches(updated);
    // Sincronizar automáticamente los horarios de RRHH SOLO desde la fecha de vigencia en adelante (nunca retroactivo)
    const savedBranchName = (branchForm.name || editingBranch?.name || '').trim() || undefined;
    void syncRRHHLegajosWithBranches(updated, savedBranchName, {
      effectiveFromDate: effectiveFrom,
    });
    setEditingBranch(null);
    setIsCreatingBranch(false);
    triggerSaveNotice();
  };

  const handleSetAsHeadquarters = (branchId: string) => {
    const updated = setHeadquartersBranch(branches, branchId);
    onUpdateBranches(updated);
    if (typeof window !== 'undefined') {
      localStorage.setItem('pampero_catalog_branches', JSON.stringify(updated));
    }
    saveFirestoreBranches(updated);
    triggerSaveNotice();
  };

  const handleDeleteBranch = (id: string) => {
    if (confirm('¿Estás seguro de que deseás eliminar esta sucursal?')) {
      const updated = branches.filter((b) => b.id !== id);
      onUpdateBranches(updated);
      if (typeof window !== 'undefined') {
        localStorage.setItem('pampero_catalog_branches', JSON.stringify(updated));
      }
      saveFirestoreBranches(updated);
      deleteFirestoreBranch(id);
      triggerSaveNotice();
    }
  };

  const handleGlobalSave = () => {
    onUpdateTheme(theme);
    onUpdateProducts(products);
    saveCatalogBackup(products);
    onUpdatePromotions(promotions);
    onUpdateBranches(branches);
    onUpdateCoupons(coupons);

    if (typeof window !== 'undefined') {
      localStorage.setItem('pampero_catalog_theme', JSON.stringify(theme));
      localStorage.setItem('pampero_theme_config', JSON.stringify(theme));
      localStorage.setItem('pampero_catalog_products', JSON.stringify(products));
      localStorage.setItem('pampero_catalog_branches', JSON.stringify(branches));
      localStorage.setItem('pampero_discount_coupons', JSON.stringify(coupons));
      if (theme.customLogoUrl) {
        localStorage.setItem('pampero_custom_logo', theme.customLogoUrl);
      }
      if (theme.logoHeight) {
        localStorage.setItem('pampero_logo_height', theme.logoHeight.toString());
      }
    }
    triggerSaveNotice();
  };

  const filteredProducts = products.filter(
    (p) =>
      p.name.toLowerCase().includes(productSearch.toLowerCase()) ||
      p.code.toLowerCase().includes(productSearch.toLowerCase()) ||
      p.category.toLowerCase().includes(productSearch.toLowerCase()) ||
      p.subCategory.toLowerCase().includes(productSearch.toLowerCase())
  );

  const RAW_TAB_CATEGORIES = [
    {
      id: 'catalog',
      title: 'Catálogo & Productos',
      tabs: [
        { key: 'products', label: 'Productos & SKU', icon: Package },
        { key: 'variants', label: 'Talles & Especiales', icon: Shirt },
        { key: 'categories', label: 'Categorías y Árbol', icon: FolderTree },
        { key: 'mass_images', label: 'Carga Masiva Fotos', icon: Images },
        { key: 'lookbook', label: 'Lookbook & Estilos', icon: Sparkles },
        { key: 'uniform_simulator', label: 'Simulador Dotación', icon: Layers },
      ],
    },
    {
      id: 'sales_ops',
      title: 'Ventas & Operaciones',
      tabs: [
        { key: 'promos', label: 'Promociones & Banners', icon: Tag },
        { key: 'calendar', label: 'Calendario, Feriados & Banners', icon: Calendar },
        { key: 'coupons', label: 'Cupones de Descuento', icon: Ticket },
        { key: 'quotes', label: 'Solicitudes y Cotizaciones', icon: Receipt },
        { key: 'kanban_config', label: 'Gestión & Etapas Kanban', icon: Sliders },
        { key: 'sales_studio', label: 'Venta, Tableros & Códigos', icon: BarChart3 },
        { key: 'closing_auditor', label: 'Auditor de Cierres (Dragonfish)', icon: FileSearch },
        { key: 'branches', label: 'Sucursales Mendoza', icon: Building2 },
      ],
    },
    {
      id: 'rrhh',
      title: 'RRHH & Personal',
      tabs: [
        { key: 'rrhh_admin', label: 'RRHH, Legajos y Horarios', icon: Users },
      ],
    },
    {
      id: 'finance',
      title: 'Precios, Costos, Finanzas & Contabilidad',
      tabs: [
        { key: 'prices', label: 'Precios & Listas Maestras', icon: DollarSign },
        { key: 'pricing_formulas', label: 'Fórmulas & Reglas de Precios', icon: Calculator },
        { key: 'cost_categories', label: 'Caja Chica & Rubros de Costos', icon: Scale },
        { key: 'supplier_cost_profiles', label: 'Proveedores & Fletes (Costos)', icon: Truck },
        { key: 'finance_gateways', label: 'Tarjetas, MP & Comisiones', icon: CreditCard },
        { key: 'accounting_chart', label: 'Contabilidad & Plan de Cuentas', icon: BookOpen },
      ],
    },
    {
      id: 'site_config',
      title: 'Configuración del Sitio',
      tabs: [
        { key: 'theme', label: 'Logo & Estilos Visuales', icon: Palette },
        { key: 'site_texts', label: 'Textos de la Interfaz', icon: Type },
        { key: 'sizing_portal', label: 'Portal Curva de Talles', icon: Sliders },
        { key: 'notifications', label: 'Notificaciones', icon: Bell },
      ],
    },
    {
      id: 'users_security',
      title: 'Usuarios & Seguridad',
      tabs: [
        { key: 'users', label: 'Usuarios & Clientes', icon: Users },
        { key: 'permissions', label: 'Permisos & Roles', icon: UserCheck },
        { key: 'security', label: 'Seguridad & 2FA', icon: ShieldCheck },
        ...(isMasterOwner
          ? [{ key: 'data_reset' as AdminTabKey, label: 'Reiniciar Datos (De Cero)', icon: Trash2 }]
          : []),
      ],
    },
    {
      id: 'audit_analytics',
      title: 'Auditoría & Analítica',
      tabs: [
        { key: 'audit_logs', label: 'Registro de Auditoría', icon: FileText },
        { key: 'analytics', label: 'Métricas & Estadísticas', icon: BarChart3 },
      ],
    },
  ];

  const TAB_CATEGORIES = applyOrderedFilter(
    RAW_TAB_CATEGORIES,
    (cat) => cat.id,
    theme.adminGroupOrder
  );

  const filteredSidebarCategories = useMemo(() => {
    const trimmed = sidebarSearchQuery.trim();
    if (!trimmed) return [];

    const searchableCategories = TAB_CATEGORIES.map((cat) => ({
      id: cat.id,
      title: cat.title,
      tabs: cat.tabs
        .filter((t) => isTabVisible(t.key as AdminTabKey))
        .map((t) => ({
          key: t.key as string,
          label: t.label,
          icon: t.icon,
        })),
    })).filter((cat) => cat.tabs.length > 0);

    if (!isEmployee) {
      searchableCategories.push({
        id: 'system_updates_group',
        title: 'Sistema & Novedades',
        tabs: [
          {
            key: 'system_updates',
            label: 'Actualizaciones & Novedades',
            icon: History,
          },
        ],
      });
    }

    return filterAdminSidebarCategories(searchableCategories, trimmed);
  }, [TAB_CATEGORIES, sidebarSearchQuery, isTabVisible, isEmployee]);

  const handleSelectSearchResult = (tabKey: string) => {
    if (tabKey === 'system_updates') {
      setIsUpdatesModalOpen(true);
      setIsMobileSidebarOpen(false);
      return;
    }
    setActiveTab(tabKey as AdminTabKey);
    setIsMobileSidebarOpen(false);
  };

  const getActiveTabInfo = () => {
    for (const cat of TAB_CATEGORIES) {
      const found = cat.tabs.find((t) => t.key === activeTab);
      if (found) {
        return { category: cat.title, tab: found.label, Icon: found.icon };
      }
    }
    return { category: 'Administración', tab: 'Panel General', Icon: Sliders };
  };

  const activeTabInfo = getActiveTabInfo();
  const ActiveIcon = activeTabInfo.Icon;

  const st = theme.siteTexts;
  const sidebarBg = theme.sidebarBgColor || theme.primaryColor || '#18231C';
  const isSidebarDark = isColorDark(sidebarBg);
  const sidebarText = theme.sidebarTextColor || (isSidebarDark ? '#DCD4C9' : '#18231C');
  const sidebarActiveBg = theme.sidebarActiveBgColor || (isSidebarDark ? '#2B3B30' : '#ECE5DC');
  const sidebarAccent = theme.sidebarAccentColor || theme.accentColor || '#FDB813';
  const sidebarMutedText = isSidebarDark ? '#A69E94' : '#6F6860';
  const sidebarBorderClass = isSidebarDark ? 'border-white/10' : 'border-black/10';
  const panelPageBg = theme.panelBgColor || '#FAF8F5';
  const panelText = theme.panelTextColor || '#18231C';
  const panelAccent = theme.panelAccentColor || '#B9522F';
  const panelBorder = theme.panelBorderColor || '#DCD4C9';

  return (
    <div
      style={{ backgroundColor: panelPageBg, color: panelText }}
      className="fixed inset-0 z-50 flex flex-col md:flex-row w-screen h-screen overflow-hidden animate-fadeIn font-sans"
    >
      
      {/* Mobile Sidebar Overlay */}
      {isMobileSidebarOpen && (
        <div 
          onClick={() => setIsMobileSidebarOpen(false)}
          className="md:hidden fixed inset-0 bg-black/60 z-30 backdrop-blur-2xs"
        />
      )}

      {/* SIDEBAR DASHBOARD NAVIGATION */}
      <aside
        style={{
          backgroundColor: adminSidebarOv?.bgColor || sidebarBg,
          color: adminSidebarOv?.textColor || sidebarText,
          ...(adminSidebarOv?.borderColor ? { borderColor: adminSidebarOv.borderColor } : {}),
        }}
        className={`fixed md:static inset-y-0 left-0 z-40 flex flex-col h-full transition-all duration-200 ease-in-out shrink-0 ${
          isMobileSidebarOpen ? 'translate-x-0 w-64 max-w-[85vw]' : '-translate-x-full md:translate-x-0'
        } ${
          isDesktopSidebarCollapsed
            ? 'md:w-0 md:overflow-hidden md:border-r-0'
            : 'md:w-64 border-r border-black/30'
        } ${isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''}`}
      >
        {/* Sidebar Brand Header */}
        <div
          onClick={() => {
            if (isEditMode) {
              selectElement({
                id: 'admin.sidebar',
                label: 'Barra Lateral Panel',
                defaultLabel: st?.adminPanelTitle || 'Panel de Control',
              });
            }
          }}
          className={`px-2.5 py-2.5 border-b ${sidebarBorderClass} flex items-center justify-between gap-1.5 ${
            isEditMode ? 'cursor-pointer hover:bg-white/5' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <PamperoLogo 
              customUrl={theme.customLogoUrl || theme.logoUrl}
              height={theme.logoHeight ? Math.min(theme.logoHeight, 24) : 22}
              size="sm"
              onDarkBackground={isSidebarDark}
              variant={isSidebarDark ? 'light' : 'dark'}
              navBgColor={adminSidebarOv?.bgColor || sidebarBg}
            />
            <div className="min-w-0 flex-1">
              <h2
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[11px] uppercase tracking-wide truncate leading-tight"
              >
                {adminSidebarOv?.label || st?.adminPanelTitle || 'Panel de Control'}
              </h2>
              <span
                style={{ color: adminSidebarOv?.textColor || sidebarText }}
                className="text-[10px] opacity-80 block font-mono truncate leading-tight mt-0.5"
              >
                {adminSidebarOv?.subtitle || st?.adminPanelSubtitle || 'Gran Mendoza'}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isSidebarSearchOpen) {
                  setIsSidebarSearchOpen(false);
                  setSidebarSearchQuery('');
                } else {
                  setIsSidebarSearchOpen(true);
                }
              }}
              style={{
                color: isSidebarSearchOpen
                  ? sidebarAccent
                  : (adminSidebarOv?.textColor || sidebarText),
              }}
              className={`p-1 rounded-xs cursor-pointer shrink-0 transition-colors ${
                isSidebarSearchOpen ? 'bg-white/15' : 'hover:bg-black/15'
              }`}
              aria-label="Buscar en Panel de Control"
              aria-expanded={isSidebarSearchOpen}
              title="Buscar sección por palabra clave (Ctrl+K)"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsDesktopSidebarCollapsed(true)}
              style={{ color: adminSidebarOv?.textColor || sidebarText }}
              className="hidden md:inline-flex p-1 hover:bg-black/15 rounded-xs cursor-pointer shrink-0 transition-colors"
              title="Ocultar barra lateral"
            >
              <X className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(false)}
              style={{ color: adminSidebarOv?.textColor || sidebarText }}
              className="md:hidden p-1 hover:bg-black/15 rounded-xs cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Minimal Expandable Keyword Search Bar */}
        {isSidebarSearchOpen && (
          <div className={`px-2.5 py-2 border-b ${sidebarBorderClass} bg-black/15`}>
            <div
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-xs border ${
                isSidebarDark
                  ? 'bg-black/25 border-white/15 focus-within:border-[#FDB813]'
                  : 'bg-white border-black/15 focus-within:border-[#18231C]'
              }`}
            >
              <Search
                style={{ color: sidebarMutedText }}
                className="w-3.5 h-3.5 shrink-0"
              />
              <input
                ref={sidebarSearchInputRef}
                type="text"
                value={sidebarSearchQuery}
                onChange={(e) => setSidebarSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSidebarSearchQuery('');
                    setIsSidebarSearchOpen(false);
                  } else if (e.key === 'Enter') {
                    const firstMatch = filteredSidebarCategories[0]?.tabs[0];
                    if (firstMatch) {
                      e.preventDefault();
                      handleSelectSearchResult(firstMatch.key);
                    }
                  }
                }}
                placeholder="Buscar sección o palabra clave..."
                aria-label="Buscar sección del Panel de Control"
                style={{ color: isSidebarDark ? '#FAF8F5' : '#18231C' }}
                className="w-full min-w-0 bg-transparent text-[11px] font-medium placeholder:opacity-60 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (sidebarSearchQuery) {
                    setSidebarSearchQuery('');
                    sidebarSearchInputRef.current?.focus();
                  } else {
                    setIsSidebarSearchOpen(false);
                  }
                }}
                style={{ color: sidebarMutedText }}
                className="p-0.5 hover:opacity-100 opacity-75 cursor-pointer shrink-0"
                aria-label={sidebarSearchQuery ? 'Limpiar búsqueda' : 'Cerrar buscador'}
                title={sidebarSearchQuery ? 'Limpiar' : 'Cerrar'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Sidebar Grouped Nav Categories (Live Visual Editor / Keyword Search Results) */}
        <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3.5 scrollbar-thin">
          {sidebarSearchQuery.trim() ? (
            filteredSidebarCategories.length > 0 ? (
              filteredSidebarCategories.map((cat) => (
                <div key={cat.id} className="space-y-1">
                  <div
                    style={{ color: sidebarMutedText }}
                    className="px-2 text-[9px] font-black uppercase tracking-[0.14em]"
                  >
                    {cat.title}
                  </div>
                  <div className="space-y-0.5">
                    {cat.tabs.map((t) => {
                      const TabIcon = t.icon;
                      const isActive = t.key !== 'system_updates' && activeTab === t.key;
                      return (
                        <button
                          key={t.key}
                          type="button"
                          onClick={() => handleSelectSearchResult(t.key)}
                          style={{
                            backgroundColor: isActive ? sidebarActiveBg : undefined,
                            color: isActive ? sidebarAccent : sidebarText,
                          }}
                          className={`w-full px-2 py-1.5 rounded-xs text-left flex items-start gap-2 transition-colors cursor-pointer ${
                            isActive ? 'font-bold' : 'hover:bg-white/8 font-medium'
                          }`}
                        >
                          <TabIcon
                            style={{ color: isActive ? sidebarAccent : sidebarMutedText }}
                            className="w-3.5 h-3.5 shrink-0 mt-0.5"
                          />
                          <span className="min-w-0 flex-1 leading-tight">
                            <span className="block text-[11px] truncate">{t.label}</span>
                            {t.matchedKeyword && (
                              <span
                                style={{ color: sidebarMutedText }}
                                className="block text-[9px] font-normal truncate mt-0.5"
                              >
                                Coincide: {t.matchedKeyword}
                              </span>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))
            ) : (
              <div className="px-2 py-6 text-center space-y-2">
                <p style={{ color: sidebarMutedText }} className="text-[11px] leading-snug">
                  Sin coincidencias para <strong style={{ color: sidebarText }}>"{sidebarSearchQuery.trim()}"</strong>
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setSidebarSearchQuery('');
                    sidebarSearchInputRef.current?.focus();
                  }}
                  style={{ color: sidebarAccent }}
                  className="text-[10px] font-bold uppercase tracking-wider hover:underline cursor-pointer"
                >
                  Limpiar búsqueda
                </button>
              </div>
            )
          ) : (
            TAB_CATEGORIES.map((cat, catIdx) => {
              const visibleTabs = cat.tabs.filter((t) => isTabVisible(t.key as AdminTabKey));
              if (visibleTabs.length === 0) return null;

              return (
                <EditableSidebarNavGroup
                  key={catIdx}
                  groupId={`admin.${catIdx}`}
                  title={cat.title}
                  compact
                  items={visibleTabs.map((t): SidebarNavItemConfig => ({
                    key: t.key,
                    label: t.label,
                    icon: t.icon,
                    buttonId: `admin-tab-${t.key}`,
                    active: activeTab === t.key,
                    onClick: () => {
                      setActiveTab(t.key as AdminTabKey);
                      setIsMobileSidebarOpen(false);
                    },
                  }))}
                  sidebarText={sidebarText}
                  sidebarMutedText={sidebarMutedText}
                  sidebarAccent={sidebarAccent}
                  sidebarActiveBg={sidebarActiveBg}
                />
              );
            })
          )}
        </div>

        {/* Sidebar Bottom Footer Actions */}
        <div className={`p-2.5 border-t ${sidebarBorderClass} space-y-2 bg-black/15`}>
          <button
            id="btn-sidebar-global-save"
            type="button"
            onClick={handleGlobalSave}
            className="w-full py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Guardar Cambios</span>
          </button>

          <QuickTaskSidebarButton variant="sidebar" moduleLabel="Administración" />

          <button
            id="btn-sidebar-return-hub"
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: isSidebarDark ? '#FAF8F5' : '#18231C' }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{st?.adminPanelBackBtnText || 'Volver al menú'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN DASHBOARD CONTENT AREA */}
      <div
        style={{ backgroundColor: panelPageBg }}
        className="flex-1 flex flex-col h-full min-w-0"
      >
        
        {/* Top Header Navigation Bar (Single-line compact) */}
        <header
          style={{
            backgroundColor: adminHeaderOv?.bgColor || '#FFFFFF',
            color: adminHeaderOv?.textColor || panelText,
            borderColor: adminHeaderOv?.borderColor || panelBorder,
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'admin.header',
                label: 'Barra Superior Panel',
                defaultLabel: activeTabInfo.tab,
              });
            }
          }}
          className={`border-b px-3 sm:px-4 py-2 flex items-center justify-between gap-2 shrink-0 shadow-2xs z-10 ${
            isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="md:hidden p-1.5 text-[#18231C] hover:bg-[#FAF8F5] rounded-xs cursor-pointer"
              title="Abrir menú lateral"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isDesktopSidebarCollapsed && (
              <button
                type="button"
                onClick={() => setIsDesktopSidebarCollapsed(false)}
                className="hidden md:inline-flex items-center gap-1.5 px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer transition-colors shrink-0"
                title="Mostrar barra lateral"
              >
                <PanelLeftOpen className="w-4 h-4" />
                <span>Menú</span>
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0">
              <h1
                style={{ color: adminHeaderOv?.textColor || panelText }}
                className="font-display font-bold text-base sm:text-lg uppercase tracking-wider flex items-center gap-1.5 leading-none truncate"
              >
                <ActiveIcon className="w-4 h-4 shrink-0" style={{ color: panelAccent }} />
                <span className="truncate">{activeTabInfo.tab}</span>
                {savedNotice && (
                  <span className="text-[10px] bg-emerald-100 text-emerald-800 border border-emerald-300 px-2 py-0.5 rounded-xs flex items-center gap-1 font-sans font-semibold shrink-0">
                    <Check className="w-3 h-3 text-emerald-600" /> Guardado
                  </span>
                )}
              </h1>
              <span className="hidden lg:inline-flex items-center gap-1 text-[10px] opacity-65 uppercase font-bold tracking-wider shrink-0">
                <ChevronRight className="w-3 h-3 text-[#A69E94]" />
                <span>{activeTabInfo.category}</span>
              </span>
            </div>
          </div>

          <InternalHeaderActions
            moduleLabel="Administración"
            helpModule="admin"
            helpSubTab={activeTab}
            onBackToHub={onClose}
            backLabel={st?.adminPanelBackBtnText || 'Volver al Menú'}
            rightSlot={
              <>
                <CustomActionButtonsBar
                  buttons={theme.adminCustomButtons}
                  fallbackWhatsapp={theme.whatsappNumber}
                  compact
                />
                <button
                  id="btn-global-save-admin"
                  type="button"
                  onClick={handleGlobalSave}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xs text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  title="Guardar todos los cambios"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Guardar</span>
                </button>
              </>
            }
          />
        </header>

        {/* Tab Content Body (Full width, compact padding) */}
        <div className="flex-1 overflow-y-auto px-3 py-2.5 sm:px-4 sm:py-3 bg-[#FAF8F5]">

          {/* TAB 1: PROMOCIONES */}
          {activeTab === 'promos' && (
            <AdminPromosTab
              promotions={promotions}
              products={products}
              onUpdatePromotions={onUpdatePromotions}
              setPromotions={setPromotions}
              onUpdateProducts={onUpdateProducts}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 2: CARGA MASIVA DE IMÁGENES & GOOGLE DRIVE */}
          {activeTab === 'mass_images' && (
            <AdminMassImagesTab
              products={products}
              onUpdateProducts={onUpdateProducts}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 3: PRECIOS & PLANILLAS */}
          {activeTab === 'prices' && (
            <AdminPricesTab
              products={products}
              onUpdateProducts={onUpdateProducts}
              triggerSaveNotice={triggerSaveNotice}
              volumeDiscounts={volumeDiscounts}
              onUpdateVolumeDiscounts={onUpdateVolumeDiscounts}
              categories={currentHierarchy}
              userSession={userSession || undefined}
              onOpenPricingModule={onOpenPricingModule}
            />
          )}

          {/* TAB: SUBCATEGORÍAS & RUBROS */}
          {activeTab === 'categories' && (
            <AdminCategoriesTab
              categories={currentHierarchy}
              onUpdateCategories={onUpdateCategories}
              products={products}
              onUpdateProducts={onUpdateProducts}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 4: CÓDIGOS DE DESCUENTO */}
          {activeTab === 'coupons' && (
            <AdminCouponsTab
              coupons={coupons}
              onUpdateCoupons={onUpdateCoupons}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 5: LOGO, COLORES & FUENTES */}
          {activeTab === 'theme' && (
            <AdminThemeTab
              theme={theme}
              onUpdateTheme={onUpdateTheme}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: TEXTOS DE LA INTERFAZ */}
          {activeTab === 'site_texts' && (
            <AdminSiteTextsTab
              theme={theme}
              onUpdateTheme={onUpdateTheme}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: LOOKBOOK INTERACTIVO */}
          {activeTab === 'lookbook' && (
            <AdminLookbookTab
              lookbook={lookbook || []}
              products={products}
              theme={theme}
              onUpdateLookbook={onUpdateLookbook || (() => {})}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 6: PRODUCTOS */}
          {activeTab === 'products' && (
            <div className="p-4 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3 rounded-xs border border-[#DCD4C9]">
                <div className="relative w-full sm:w-80">
                  <Search className="w-4 h-4 text-[#6F6860] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Buscar producto por nombre o código..."
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xs border border-[#DCD4C9] text-[#18231C] focus:border-[#FDB813] outline-none"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setIsBulkImportOpen(true)}
                  className="w-full sm:w-auto px-4 py-2 rounded-xs bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-xs transition-colors cursor-pointer"
                  title="Importar catálogo masivamente desde Excel o Google Sheets"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-300" />
                  Carga Masiva (Excel / Sheets)
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setEditingProduct(null);
                    setStandardSizesInput('38, 40, 42, 44, 46, 48');
                    setFirebaseErrorNotice(null);
                    setNewPhotoUrl('');
                    setNewPhotoUrlMen('');
                    setNewPhotoUrlWomen('');
                    setProductForm({
                      code: '',
                      name: '',
                      category: 'Hombre',
                      section: '',
                      subCategory: '',
                      description: '',
                      features: ['Calidad Pampero Garantizada', '100% Algodón Reforzado'],
                      price: 0,
                      corporatePrice: 0,
                      discountPercentage: 0,
                      promotionTag: '',
                      isUnisex: false,
                      isCorporateOnly: false,
                      specialSizeRanges: [],
                      image: 'https://images.unsplash.com/photo-1544923246-77307dd654cb?auto=format&fit=crop&w=800&q=80',
                      images: ['https://images.unsplash.com/photo-1544923246-77307dd654cb?auto=format&fit=crop&w=800&q=80'],
                      imagesMen: [],
                      imagesWomen: [],
                      availableColors: [],
                      availableSizes: ['38', '40', '42', '44', '46', '48'],
                      standardSizes: '38, 40, 42, 44, 46, 48',
                      inStock: true,
                    });
                    setIsCreatingProduct(true);
                  }}
                  className="w-full sm:w-auto px-4 py-2 rounded-xs bg-[#18231C] hover:bg-black text-[#F5F2EC] text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-xs cursor-pointer"
                >
                  <Plus className="w-4 h-4" style={{ color: theme.accentColor || '#FDB813' }} />
                  Nuevo Producto
                </button>
              </div>

              {/* Product Form Modal/Inline */}
              {(isCreatingProduct || editingProduct) && (
                <form
                  onSubmit={handleSaveProduct}
                  className="bg-white p-5 rounded-xs border-2 border-[#18231C] shadow-lg space-y-4 animate-fadeIn"
                >
                  <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-2">
                    <h4 className="font-bold text-sm text-[#18231C] uppercase tracking-wider">
                      {editingProduct ? `Editar: ${editingProduct.name}` : 'Crear Nuevo Producto'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCreatingProduct(false);
                        setEditingProduct(null);
                      }}
                      className="text-[#6F6860] hover:text-[#18231C] text-xs font-semibold"
                    >
                      ✕ Cancelar
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Código / SKU *</label>
                      <input
                        type="text"
                        required
                        value={productForm.code}
                        onChange={(e) => setProductForm({ ...productForm, code: e.target.value })}
                        className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-mono"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Nombre del Producto *</label>
                      <input
                        type="text"
                        required
                        value={productForm.name}
                        onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                        className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-medium"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Categoría Principal *</label>
                      <select
                        value={productForm.category || 'Hombre'}
                        onChange={(e) => {
                          const newCatName = e.target.value as MainCategory;
                          const foundCat = currentHierarchy.find((c) => c.name === newCatName) || currentHierarchy[0];
                          const defaultSec = foundCat.sections[0]?.name || 'Urbano';
                          const defaultSub = foundCat.sections[0]?.subCategories[0] || 'Abrigos';
                          setProductForm({
                            ...productForm,
                            category: newCatName,
                            section: defaultSec,
                            subCategory: defaultSub,
                          });
                        }}
                        className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-semibold bg-white"
                      >
                        {currentHierarchy.map((cat) => (
                          <option key={cat.name} value={cat.name}>
                            {cat.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Sección / Línea *</label>
                      {(() => {
                        const targetCatName = productForm.category || 'Hombre';
                        const currentCat = currentHierarchy.find((c) => c.name === targetCatName) || currentHierarchy[0];
                        return (
                          <select
                            value={productForm.section || currentCat.sections[0]?.name || 'Urbano'}
                            onChange={(e) => {
                              const newSec = e.target.value;
                              const foundSec = currentCat.sections.find((s) => s.name === newSec);
                              setProductForm({
                                ...productForm,
                                section: newSec,
                                subCategory: foundSec?.subCategories[0] || 'General',
                              });
                            }}
                            className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-semibold bg-white"
                          >
                            {currentCat.sections.map((s) => (
                              <option key={s.name} value={s.name}>
                                {s.name}
                              </option>
                            ))}
                          </select>
                        );
                      })()}
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Subcategoría *</label>
                      {(() => {
                        const targetCatName = productForm.category || 'Hombre';
                        const currentCat = currentHierarchy.find((c) => c.name === targetCatName) || currentHierarchy[0];
                        const currentSec = currentCat.sections.find((s) => s.name === productForm.section) || currentCat.sections[0];
                        return (
                          <select
                            value={productForm.subCategory || currentSec?.subCategories[0] || 'Abrigos'}
                            onChange={(e) => setProductForm({ ...productForm, subCategory: e.target.value })}
                            className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-semibold bg-white"
                          >
                            {currentSec?.subCategories.map((sub) => (
                              <option key={sub} value={sub}>
                                {sub}
                              </option>
                            ))}
                          </select>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Precio Minorista ($) *</label>
                      <input
                        type="number"
                        required
                        value={productForm.price}
                        onChange={(e) => setProductForm({ ...productForm, price: Number(e.target.value) })}
                        className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Precio Empresa / Mayorista ($)</label>
                      <input
                        type="number"
                        value={productForm.corporatePrice}
                        onChange={(e) => setProductForm({ ...productForm, corporatePrice: Number(e.target.value) })}
                        className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs text-blue-900 font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1">Descuento (%)</label>
                      <input
                        type="number"
                        min="0"
                        max="90"
                        value={productForm.discountPercentage}
                        onChange={(e) => setProductForm({ ...productForm, discountPercentage: Number(e.target.value) })}
                        className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-bold"
                        style={{ color: theme.accentColor || '#FDB813' }}
                      />
                    </div>
                  </div>

                  {/* Clasificación: Unisex e Industria / Corporativo */}
                  <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C]">
                      Clasificación de Catálogo (Unisex & Corporativo)
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <label className="flex items-start gap-2 p-2.5 bg-white border border-[#DCD4C9] rounded-xs cursor-pointer hover:border-[#18231C] transition-colors">
                        <input
                          type="checkbox"
                          checked={Boolean(productForm.isUnisex)}
                          onChange={(e) => setProductForm({ ...productForm, isUnisex: e.target.checked })}
                          className="mt-0.5 rounded text-[#18231C] focus:ring-[#FDB813]"
                        />
                        <div>
                          <span className="text-xs font-bold text-[#18231C] block">
                            Artículo Unisex
                          </span>
                          <span className="text-[11px] text-[#6F6860] block leading-tight mt-0.5">
                            Se mostrará automáticamente en ambas categorías de Hombre y Mujer.
                          </span>
                        </div>
                      </label>

                      <label className={`flex items-start gap-2 p-2.5 rounded-xs border cursor-pointer transition-colors ${
                        productForm.isCorporateOnly
                          ? 'bg-amber-50/70 border-amber-300'
                          : 'bg-white border-[#DCD4C9] hover:border-[#18231C]'
                      }`}>
                        <input
                          type="checkbox"
                          checked={Boolean(productForm.isCorporateOnly)}
                          onChange={(e) => {
                            const isCorp = e.target.checked;
                            setProductForm({
                              ...productForm,
                              isCorporateOnly: isCorp,
                            });
                          }}
                          className="mt-0.5 rounded text-amber-600 focus:ring-[#FDB813]"
                        />
                        <div>
                          <span className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                            Exclusivo Venta Corporativa
                          </span>
                          <span className="text-[11px] text-[#6F6860] block leading-tight mt-0.5">
                            Marcar solo si es un producto exclusivo para empresas/dotaciones y no debe ofrecerse a particulares.
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Control de Stock (Ocultamiento automático) */}
                  <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-[#18231C]" />
                        Control de Stock y Disponibilidad
                      </label>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-xs uppercase tracking-wider ${
                        productForm.inStock !== false
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                          : 'bg-rose-100 text-rose-800 border border-rose-300'
                      }`}>
                        {productForm.inStock !== false ? '● En Stock (Visible)' : '○ Sin Stock (Oculto)'}
                      </span>
                    </div>

                    <p className="text-[11px] text-[#6F6860]">
                      Si se marca como <strong>Sin Stock</strong>, el producto dejará de ser visible automáticamente en la vista pública del catálogo de clientes para evitar consultas por prendas agotadas.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <label className={`flex items-start gap-2.5 p-2.5 rounded-xs border cursor-pointer transition-all ${
                        productForm.inStock !== false
                          ? 'bg-emerald-50/70 border-emerald-500 ring-1 ring-emerald-500'
                          : 'bg-white border-[#DCD4C9] opacity-70 hover:opacity-100'
                      }`}>
                        <input
                          type="radio"
                          name="adminProductInStock"
                          checked={productForm.inStock !== false}
                          onChange={() => setProductForm({ ...productForm, inStock: true })}
                          className="mt-0.5 text-emerald-600 focus:ring-emerald-500"
                        />
                        <div>
                          <span className="text-xs font-bold text-emerald-950 block flex items-center gap-1">
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            En Stock (Disponible)
                          </span>
                          <span className="text-[11px] text-emerald-800/80 block leading-tight mt-0.5">
                            Exhibir de manera normal en el catálogo público y cotizador.
                          </span>
                        </div>
                      </label>

                      <label className={`flex items-start gap-2.5 p-2.5 rounded-xs border cursor-pointer transition-all ${
                        productForm.inStock === false
                          ? 'bg-rose-50 border-rose-500 ring-1 ring-rose-500'
                          : 'bg-white border-[#DCD4C9] opacity-70 hover:opacity-100'
                      }`}>
                        <input
                          type="radio"
                          name="adminProductInStock"
                          checked={productForm.inStock === false}
                          onChange={() => setProductForm({ ...productForm, inStock: false })}
                          className="mt-0.5 text-rose-600 focus:ring-rose-500"
                        />
                        <div>
                          <span className="text-xs font-bold text-rose-950 block flex items-center gap-1">
                            <EyeOff className="w-3.5 h-3.5 text-rose-600" />
                            Sin Stock (Agotado)
                          </span>
                          <span className="text-[11px] text-rose-800/80 block leading-tight mt-0.5">
                            Ocultar automáticamente de la vista pública de clientes.
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>

                  {/* Talles Especiales y Precios Diferenciados */}
                  <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 border-b border-[#DCD4C9] pb-2">
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                          <Sliders className="w-3.5 h-3.5 text-[#FDB813]" />
                          Talles Especiales y Precios Diferenciados (Sufijos: -1, -2, etc.)
                        </label>
                        <p className="text-[11px] text-[#6F6860]">
                          Permite que un mismo producto maneje variantes de talles grandes con precio distinto y código sufijo en la cotización.
                        </p>
                      </div>
                      <span className="text-xs font-mono font-bold text-[#6F6860]">
                        {(productForm.specialSizeRanges || []).length} rangos activos
                      </span>
                    </div>

                    {/* Active Special Size Ranges List */}
                    {(productForm.specialSizeRanges && productForm.specialSizeRanges.length > 0) && (
                      <div className="space-y-1.5">
                        {productForm.specialSizeRanges.map((range, rIdx) => {
                          const resolvedSizes = resolveSpecialRangeSizes(range);
                          return (
                            <div
                              key={rIdx}
                              className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-white border border-[#DCD4C9] rounded-xs text-xs"
                            >
                              <div className="space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold bg-[#18231C] text-white px-2 py-0.5 rounded-xs">
                                    {normalizeSpecialSuffix(range.suffix)}
                                  </span>
                                  <span className="font-semibold text-[#18231C]">
                                    {range.sizeRangeLabel || range.rangeLabel || range.label}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#6F6860] font-mono">
                                  Talles incluidos:{' '}
                                  <strong className="text-[#18231C]">
                                    {resolvedSizes.length > 0 ? resolvedSizes.join(', ') : 'Sin talles asignados'}
                                  </strong>
                                </div>
                              </div>
                              <div className="flex items-center gap-2.5 flex-wrap">
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] text-neutral-600">Min ($):</span>
                                  <input
                                    type="number"
                                    value={range.price}
                                    onChange={(e) => {
                                      const val = Number(e.target.value) || 0;
                                      const updated = (productForm.specialSizeRanges || []).map((r, idx) =>
                                        idx === rIdx ? { ...r, price: val } : r
                                      );
                                      setProductForm({ ...productForm, specialSizeRanges: updated });
                                    }}
                                    className="w-24 px-1.5 py-0.5 border border-[#DCD4C9] rounded-xs font-mono font-bold text-[#18231C]"
                                  />
                                </div>
                                <div className="flex items-center gap-1">
                                  <span className="text-[10px] text-blue-800">May ($):</span>
                                  <input
                                    type="number"
                                    value={range.corporatePrice || ''}
                                    placeholder={String(Math.round(range.price * 0.85))}
                                    onChange={(e) => {
                                      const val = e.target.value ? Number(e.target.value) : undefined;
                                      const updated = (productForm.specialSizeRanges || []).map((r, idx) =>
                                        idx === rIdx ? { ...r, corporatePrice: val } : r
                                      );
                                      setProductForm({ ...productForm, specialSizeRanges: updated });
                                    }}
                                    className="w-24 px-1.5 py-0.5 border border-[#DCD4C9] rounded-xs font-mono font-bold text-blue-900"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = (productForm.specialSizeRanges || []).filter((_, idx) => idx !== rIdx);
                                    setProductForm({ ...productForm, specialSizeRanges: updated });
                                  }}
                                  className="p-1 text-red-600 hover:text-red-800 hover:bg-red-50 rounded-xs cursor-pointer"
                                  title="Eliminar este rango especial"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Add Range Inline Form */}
                    <div className="p-2.5 bg-white border border-dashed border-[#DCD4C9] rounded-xs space-y-2">
                      <span className="text-[11px] font-bold text-[#4A453F] uppercase tracking-wider block">
                        + Añadir Rango de Talles Especiales
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                        <div>
                          <label className="block text-[10px] font-bold text-[#6F6860] mb-0.5">Sufijo Código</label>
                          <input
                            type="text"
                            placeholder="-1 o -2"
                            value={newRangeForm.suffix}
                            onChange={(e) => {
                              const nextSuf = e.target.value;
                              const defaults = inferDefaultRangeForSuffix(nextSuf);
                              setNewRangeForm({
                                ...newRangeForm,
                                suffix: nextSuf,
                                sizeRangeLabel: defaults.sizes.length > 0 ? defaults.rangeLabel.replace('Especiales ', '') : newRangeForm.sizeRangeLabel,
                                sizes: defaults.sizes.length > 0 ? defaults.sizes.join(', ') : newRangeForm.sizes,
                              });
                            }}
                            className="w-full px-2 py-1 border border-[#DCD4C9] rounded-xs text-xs font-mono font-bold"
                          />
                        </div>
                        <div className="col-span-1 sm:col-span-2">
                          <label className="block text-[10px] font-bold text-[#6F6860] mb-0.5">Rango / Descripción</label>
                          <input
                            type="text"
                            placeholder="ej: Talles 50 al 58"
                            value={newRangeForm.sizeRangeLabel}
                            onChange={(e) => setNewRangeForm({ ...newRangeForm, sizeRangeLabel: e.target.value })}
                            className="w-full px-2 py-1 border border-[#DCD4C9] rounded-xs text-xs font-semibold"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-1">
                          <label className="block text-[10px] font-bold text-[#6F6860] mb-0.5">Talles (ej: 50, 52, 54)</label>
                          <input
                            type="text"
                            placeholder="50, 52, 54, 56, 58"
                            value={newRangeForm.sizes}
                            onChange={(e) => setNewRangeForm({ ...newRangeForm, sizes: e.target.value })}
                            className="w-full px-2 py-1 border border-[#DCD4C9] rounded-xs text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#6F6860] mb-0.5">Precio Minorista ($)</label>
                          <input
                            type="number"
                            placeholder="58000"
                            value={newRangeForm.price}
                            onChange={(e) => setNewRangeForm({ ...newRangeForm, price: e.target.value ? Number(e.target.value) : '' })}
                            className="w-full px-2 py-1 border border-[#DCD4C9] rounded-xs text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-[#6F6860] mb-0.5">Precio Mayorista ($)</label>
                          <input
                            type="number"
                            placeholder="49000"
                            value={newRangeForm.corporatePrice}
                            onChange={(e) => setNewRangeForm({ ...newRangeForm, corporatePrice: e.target.value ? Number(e.target.value) : '' })}
                            className="w-full px-2 py-1 border border-[#DCD4C9] rounded-xs text-xs text-blue-900 font-bold"
                          />
                        </div>
                      </div>
                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (!newRangeForm.suffix.trim() || !newRangeForm.sizeRangeLabel.trim() || !newRangeForm.price) {
                              alert('Por favor completá el sufijo, la descripción del rango y el precio.');
                              return;
                            }
                            const normSuf = normalizeSpecialSuffix(newRangeForm.suffix);
                            const parsedSizes = parseSpecialSizesString(
                              newRangeForm.sizes.trim() || newRangeForm.sizeRangeLabel.trim()
                            );
                            const finalSizes = parsedSizes.length > 0
                              ? parsedSizes
                              : inferDefaultRangeForSuffix(normSuf).sizes;

                            const newRange: SpecialSizeRange = {
                              id: `range-${Date.now()}`,
                              suffix: normSuf,
                              rangeLabel: newRangeForm.sizeRangeLabel.trim(),
                              sizeRangeLabel: newRangeForm.sizeRangeLabel.trim(),
                              fromSize: finalSizes[0] || undefined,
                              toSize: finalSizes[finalSizes.length - 1] || undefined,
                              minSize: finalSizes[0] || undefined,
                              maxSize: finalSizes[finalSizes.length - 1] || undefined,
                              sizes: finalSizes,
                              price: Number(newRangeForm.price),
                              corporatePrice: newRangeForm.corporatePrice ? Number(newRangeForm.corporatePrice) : undefined,
                            };
                            setProductForm({
                              ...productForm,
                              specialSizeRanges: [...(productForm.specialSizeRanges || []), newRange],
                            });
                            // Reset form to next suffix
                            const nextSuffixNum = parseInt(newRangeForm.suffix.replace(/\D/g, ''), 10) || 1;
                            const nextSuf = `-${nextSuffixNum + 1}`;
                            const nextDefaults = inferDefaultRangeForSuffix(nextSuf);
                            setNewRangeForm({
                              suffix: nextSuf,
                              sizeRangeLabel: nextDefaults.rangeLabel.replace('Especiales ', ''),
                              sizes: nextDefaults.sizes.join(', '),
                              price: '',
                              corporatePrice: '',
                            });
                          }}
                          className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-[#F5F2EC] rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5 text-[#FDB813]" />
                          Guardar Rango Especial
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Colores, Talles Base y Etiqueta Promocional */}
                  <div className="p-3.5 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-3">
                    <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-[#B9522F]" />
                      Colores, Talles y Etiqueta de Promoción
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-[#4A453F] mb-1">
                          Colores Asignados (opcional)
                        </label>
                        <input
                          type="text"
                          placeholder="Ej: Azul Marino, Beige, Verde (vacío si no tiene)"
                          value={(productForm.availableColors || []).join(', ')}
                          onChange={(e) => {
                            const val = e.target.value;
                            const colors = val
                              .split(',')
                              .map((c) => c.trim())
                              .filter(Boolean);
                            setProductForm({ ...productForm, availableColors: colors });
                          }}
                          className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs bg-white"
                        />
                        <span className="text-[10px] text-[#6F6860] block mt-0.5">
                          Sin colores por defecto. Dejar vacío si no aplica selección de color.
                        </span>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#4A453F] mb-1 flex items-center justify-between">
                          <span>Talles Estándares *</span>
                          <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-1 rounded-xs">Texto / String</span>
                        </label>
                        <input
                          type="text"
                          placeholder="Ej: 38, 40, 42 o S, M, L, XL"
                          value={standardSizesInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setStandardSizesInput(val);
                            const sizes = val
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean);
                            setProductForm({
                              ...productForm,
                              standardSizes: val,
                              availableSizes: sizes,
                            });
                          }}
                          className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs bg-white font-medium focus:border-[#18231C] outline-none"
                        />
                        <span className="text-[10px] text-[#6F6860] block mt-0.5">
                          Permite letras, números, comas y espacios (ej: "38, 40, 42" o "S, M, L, XL").
                        </span>
                        {/* Quick Presets */}
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const v = '38, 40, 42, 44, 46, 48';
                              setStandardSizesInput(v);
                              setProductForm({
                                ...productForm,
                                standardSizes: v,
                                availableSizes: v.split(',').map((s) => s.trim()),
                              });
                            }}
                            className="text-[9px] px-1.5 py-0.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xs font-medium cursor-pointer"
                          >
                            + Pantalones (38 a 48)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const v = 'S, M, L, XL, XXL';
                              setStandardSizesInput(v);
                              setProductForm({
                                ...productForm,
                                standardSizes: v,
                                availableSizes: v.split(',').map((s) => s.trim()),
                              });
                            }}
                            className="text-[9px] px-1.5 py-0.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xs font-medium cursor-pointer"
                          >
                            + Letras (S a XXL)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const v = '39, 40, 41, 42, 43, 44, 45';
                              setStandardSizesInput(v);
                              setProductForm({
                                ...productForm,
                                standardSizes: v,
                                availableSizes: v.split(',').map((s) => s.trim()),
                              });
                            }}
                            className="text-[9px] px-1.5 py-0.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xs font-medium cursor-pointer"
                          >
                            + Calzado (39 a 45)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const v = 'Talle Único';
                              setStandardSizesInput(v);
                              setProductForm({
                                ...productForm,
                                standardSizes: v,
                                availableSizes: [v],
                              });
                            }}
                            className="text-[9px] px-1.5 py-0.5 bg-neutral-100 hover:bg-neutral-200 text-neutral-800 rounded-xs font-medium cursor-pointer"
                          >
                            + Único
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-[#4A453F] mb-1">
                          Etiqueta de Promoción
                        </label>
                        <input
                          type="text"
                          placeholder="Dejar vacío si no aplica promo"
                          value={productForm.promotionTag || ''}
                          onChange={(e) => setProductForm({ ...productForm, promotionTag: e.target.value })}
                          className="w-full px-3 py-1.5 border border-[#DCD4C9] rounded-xs text-xs bg-white"
                        />
                        <span className="text-[10px] text-[#6F6860] block mt-0.5">
                          Vacío = sin etiqueta fija en la tarjeta.
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Multi-Photo Manager & Categorization */}
                  <div className="p-4 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs space-y-4">
                    {/* Header & Gallery Tab Selector */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#DCD4C9] pb-3">
                      <div>
                        <label className="block text-xs font-bold uppercase tracking-wider text-[#18231C] flex items-center gap-2">
                          <Images className="w-4 h-4 text-[#B9522F]" />
                          <span>Galería de Fotos & Modelos (Carga Múltiple)</span>
                        </label>
                        <p className="text-[11px] text-[#6F6860] mt-0.5">
                          Subí múltiples fotos a la vez. Si los nombres tienen <strong className="text-[#18231C]">#Hombre</strong>, <strong className="text-[#18231C]">#Mujer</strong> o <strong className="text-[#18231C]">#Femenino</strong>, se asignan automáticamente.
                        </p>
                      </div>

                      {/* Tab Selector: General, Hombre, Mujer */}
                      <div className="flex items-center gap-1 bg-white p-1 rounded-xs border border-[#DCD4C9] self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={() => setActivePhotoGalleryTab('general')}
                          className={`px-3 py-1 text-xs font-bold rounded-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                            activePhotoGalleryTab === 'general'
                              ? 'bg-[#18231C] text-white shadow-2xs'
                              : 'text-[#6F6860] hover:text-[#18231C]'
                          }`}
                        >
                          <span>General</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                            activePhotoGalleryTab === 'general' ? 'bg-amber-400 text-black font-black' : 'bg-neutral-100 text-neutral-600'
                          }`}>
                            {productForm.images?.length || (productForm.image ? 1 : 0)}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActivePhotoGalleryTab('men')}
                          className={`px-3 py-1 text-xs font-bold rounded-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                            activePhotoGalleryTab === 'men'
                              ? 'bg-blue-900 text-white shadow-2xs'
                              : 'text-[#6F6860] hover:text-blue-900'
                          }`}
                        >
                          <span>Hombre (♂)</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                            activePhotoGalleryTab === 'men' ? 'bg-blue-200 text-blue-950 font-black' : 'bg-neutral-100 text-neutral-600'
                          }`}>
                            {productForm.imagesMen?.length || 0}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setActivePhotoGalleryTab('women')}
                          className={`px-3 py-1 text-xs font-bold rounded-xs transition-all cursor-pointer flex items-center gap-1.5 ${
                            activePhotoGalleryTab === 'women'
                              ? 'bg-rose-800 text-white shadow-2xs'
                              : 'text-[#6F6860] hover:text-rose-800'
                          }`}
                        >
                          <span>Mujer (♀)</span>
                          <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                            activePhotoGalleryTab === 'women' ? 'bg-rose-200 text-rose-950 font-black' : 'bg-neutral-100 text-neutral-600'
                          }`}>
                            {productForm.imagesWomen?.length || 0}
                          </span>
                        </button>
                      </div>
                    </div>

                    {/* Format hint badge */}
                    <div className="p-2.5 bg-amber-50/80 border border-amber-200/80 rounded-xs flex items-center gap-2 text-amber-900 text-xs">
                      <Sparkles className="w-4 h-4 text-[#B9522F] shrink-0" />
                      <div className="flex-1 min-w-0 text-[11px] leading-tight">
                        <strong className="font-bold">Formato inteligente Pampero: </strong>
                        <span>Nombrá tus archivos como </span>
                        <code className="bg-amber-100 px-1 py-0.5 rounded-xs font-mono font-bold text-amber-950">
                          código#color#género#posición.jpg
                        </code>
                        <span> (ej: </span>
                        <code className="bg-amber-100 px-1 py-0.5 rounded-xs font-mono text-amber-950">
                          {productForm.code || '111108004'}#C1#Femenino#1.jpg
                        </code>
                        <span>). Al subirlas se ubican solas en su modelo y posición.</span>
                      </div>
                    </div>

                    {photoUploadError && (
                      <div className="p-3 bg-red-50 border border-red-300 text-red-900 text-xs rounded-xs font-semibold flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
                          <span>{photoUploadError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setPhotoUploadError(null)}
                          className="text-red-700 hover:text-red-900 text-xs underline font-bold cursor-pointer"
                        >
                          Cerrar
                        </button>
                      </div>
                    )}

                    {/* Upload Controls Row */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* From PC */}
                      <label className="border-2 border-dashed border-[#DCD4C9] hover:border-[#18231C] bg-white p-3.5 rounded-xs flex flex-col items-center justify-center gap-1.5 cursor-pointer text-center group transition-colors">
                        <Upload className="w-5 h-5 text-[#6F6860] group-hover:scale-110 group-hover:text-[#18231C] transition-all" />
                        <span className="text-xs font-bold text-[#18231C]">
                          {isUploadingPhotos ? 'Subiendo fotos a Firebase Storage...' : `Subir fotos a ${activePhotoGalleryTab === 'men' ? 'Hombre' : activePhotoGalleryTab === 'women' ? 'Mujer' : 'General'}`}
                        </span>
                        <span className="text-[10px] text-[#6F6860]">
                          Podés seleccionar múltiples fotos juntas (JPG, PNG, WebP)
                        </span>
                        <input
                          type="file"
                          multiple
                          accept="image/*"
                          disabled={isUploadingPhotos}
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              setPendingBgRemoval({
                                files: Array.from(e.target.files),
                                scope: 'auto',
                              });
                            }
                            e.target.value = '';
                          }}
                        />
                      </label>

                      {/* By URL */}
                      <div className="border border-[#DCD4C9] bg-white p-3.5 rounded-xs flex flex-col justify-between gap-2">
                        <span className="text-xs font-bold text-[#18231C]">
                          O agregar por enlace URL:
                        </span>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            placeholder="https://..."
                            value={newPhotoUrl}
                            onChange={(e) => setNewPhotoUrl(e.target.value)}
                            className="flex-1 px-2.5 py-1.5 border border-[#DCD4C9] rounded-xs text-xs font-mono outline-none focus:border-[#FDB813]"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const trimmed = newPhotoUrl.trim();
                              if (!trimmed) return;
                              if (activePhotoGalleryTab === 'men') {
                                const list = Array.isArray(productForm.imagesMen) ? [...productForm.imagesMen] : [];
                                setProductForm((prev) => ({ ...prev, imagesMen: [...list, trimmed] }));
                              } else if (activePhotoGalleryTab === 'women') {
                                const list = Array.isArray(productForm.imagesWomen) ? [...productForm.imagesWomen] : [];
                                setProductForm((prev) => ({ ...prev, imagesWomen: [...list, trimmed] }));
                              } else {
                                const list = Array.isArray(productForm.images) ? [...productForm.images] : (productForm.image ? [productForm.image] : []);
                                setProductForm((prev) => ({
                                  ...prev,
                                  images: [...list, trimmed],
                                  image: prev.image || trimmed,
                                }));
                              }
                              setNewPhotoUrl('');
                            }}
                            className="px-3 py-1.5 bg-[#18231C] hover:bg-black text-white text-xs font-bold rounded-xs cursor-pointer shrink-0"
                          >
                            Agregar
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Preview Grid for Active Tab */}
                    {(() => {
                      let activeList: string[] = [];
                      if (activePhotoGalleryTab === 'men') {
                        activeList = productForm.imagesMen || [];
                      } else if (activePhotoGalleryTab === 'women') {
                        activeList = productForm.imagesWomen || [];
                      } else {
                        activeList = (productForm.images && productForm.images.length > 0)
                          ? productForm.images
                          : (productForm.image ? [productForm.image] : []);
                      }

                      if (activeList.length === 0) {
                        return (
                          <div className="p-6 bg-white border border-[#DCD4C9] rounded-xs text-center text-xs text-[#6F6860] space-y-1">
                            <p className="font-semibold text-[#18231C]">
                              No hay fotos cargadas todavía en la galería {activePhotoGalleryTab === 'men' ? 'Hombre' : activePhotoGalleryTab === 'women' ? 'Mujer' : 'General'}.
                            </p>
                            <p className="text-[11px]">
                              Hacé clic en &quot;Subir fotos&quot; arriba para cargar una o varias imágenes de este producto.
                            </p>
                          </div>
                        );
                      }

                      return (
                        <div className="space-y-2 pt-1">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold uppercase tracking-wider text-[#18231C]">
                              Fotos {activePhotoGalleryTab === 'men' ? 'Hombre' : activePhotoGalleryTab === 'women' ? 'Mujer' : 'General'} ({activeList.length}):
                            </span>
                            <span className="text-[10px] text-[#6F6860]">
                              Usá las flechas para ordenar. La foto #1 es la portada.
                            </span>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                            {activeList.filter(url => Boolean(url && url.trim())).map((imgUrl, idx) => {
                              const assignedColor = getAssignedColorForUrl(imgUrl);
                              const colorChoices = Array.from(
                                new Set([
                                  ...(productForm.availableColors || []),
                                  ...getSavedColorCodes().map((c) => `${c.code} - ${c.name}`),
                                ])
                              );
                              const isBgLoading = isPreparingExistingBg === imgUrl;

                              return (
                              <div
                                key={idx}
                                className={`bg-white border rounded-xs p-2 flex flex-col justify-between space-y-2 relative transition-all ${
                                  idx === 0
                                    ? 'border-2 border-[#18231C] shadow-xs'
                                    : 'border-[#DCD4C9]'
                                }`}
                              >
                                <div className="w-full h-28 rounded-xs overflow-hidden bg-neutral-100 relative">
                                  <img
                                    src={imgUrl || '/logo.png'}
                                    alt={`Foto ${idx + 1}`}
                                    className="w-full h-full object-cover"
                                    referrerPolicy="no-referrer"
                                    onError={(e) => { e.currentTarget.src = '/logo.png'; }}
                                  />
                                  <span
                                    className={`absolute top-1 left-1 px-1.5 py-0.5 rounded-xs text-[10px] font-bold ${
                                      idx === 0 ? 'bg-[#18231C] text-amber-400' : 'bg-black/70 text-white'
                                    }`}
                                  >
                                    {idx === 0 ? '★ Portada' : `#${idx + 1}`}
                                  </span>
                                  {assignedColor && (
                                    <span className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-xs text-[9px] font-bold bg-[#18231C]/85 text-white truncate max-w-[90%]">
                                      {assignedColor}
                                    </span>
                                  )}
                                </div>

                                {/* Selector de Color asociado + Botón Quitar Fondo */}
                                <div className="space-y-1.5">
                                  <select
                                    value={assignedColor}
                                    onChange={(e) => handleAssignColorToPhotoUrl(imgUrl, e.target.value)}
                                    className="w-full px-1.5 py-1 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[10px] font-semibold text-[#18231C] outline-none"
                                    title="Asociar esta foto a un color específico"
                                  >
                                    <option value="">Color: General (todos)</option>
                                    {(productForm.availableColors || []).map((col) => (
                                      <option key={`prod-${col}`} value={col}>
                                        Color: {col}
                                      </option>
                                    ))}
                                    {getSavedColorCodes().map((c) => {
                                      const already = (productForm.availableColors || []).some((ac) => colorMatchesToken(ac, c.code));
                                      if (already) return null;
                                      return (
                                        <option key={`std-${c.code}`} value={c.code}>
                                          {c.code} · {c.name}
                                        </option>
                                      );
                                    })}
                                    {colorChoices.length === 0 && null}
                                  </select>

                                  <button
                                    type="button"
                                    disabled={isBgLoading || isUploadingPhotos}
                                    onClick={() => handleRemoveBgFromExistingPhoto(imgUrl)}
                                    className="w-full py-1 px-2 rounded-xs bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900 text-[10px] font-bold uppercase tracking-wider flex items-center justify-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                                    title="Eliminar fondo y dejar en blanco puro (#FFFFFF)"
                                  >
                                    {isBgLoading ? (
                                      <>
                                        <Loader2 className="w-3 h-3 animate-spin" />
                                        <span>Cargando...</span>
                                      </>
                                    ) : (
                                      <>
                                        <Sparkles className="w-3 h-3 text-amber-700" />
                                        <span>Fondo Blanco</span>
                                      </>
                                    )}
                                  </button>
                                </div>

                                <div className="flex items-center justify-between gap-1 pt-1 border-t border-[#ECE5DC]">
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={idx === 0}
                                      onClick={() => {
                                        if (idx === 0) return;
                                        const updated = [...activeList];
                                        const temp = updated[idx];
                                        updated[idx] = updated[idx - 1];
                                        updated[idx - 1] = temp;
                                        if (activePhotoGalleryTab === 'men') {
                                          setProductForm((prev) => ({ ...prev, imagesMen: updated }));
                                        } else if (activePhotoGalleryTab === 'women') {
                                          setProductForm((prev) => ({ ...prev, imagesWomen: updated }));
                                        } else {
                                          setProductForm((prev) => ({ ...prev, images: updated, image: updated[0] }));
                                        }
                                      }}
                                      className={`p-1 rounded-xs border text-xs cursor-pointer ${
                                        idx === 0 ? 'border-neutral-200 text-neutral-300 cursor-not-allowed' : 'border-[#DCD4C9] text-[#18231C] hover:bg-[#ECE5DC]'
                                      }`}
                                      title="Mover a la izquierda"
                                    >
                                      <ArrowLeft className="w-3 h-3" />
                                    </button>

                                    <button
                                      type="button"
                                      disabled={idx === activeList.length - 1}
                                      onClick={() => {
                                        if (idx === activeList.length - 1) return;
                                        const updated = [...activeList];
                                        const temp = updated[idx];
                                        updated[idx] = updated[idx + 1];
                                        updated[idx + 1] = temp;
                                        if (activePhotoGalleryTab === 'men') {
                                          setProductForm((prev) => ({ ...prev, imagesMen: updated }));
                                        } else if (activePhotoGalleryTab === 'women') {
                                          setProductForm((prev) => ({ ...prev, imagesWomen: updated }));
                                        } else {
                                          setProductForm((prev) => ({ ...prev, images: updated, image: updated[0] }));
                                        }
                                      }}
                                      className={`p-1 rounded-xs border text-xs cursor-pointer ${
                                        idx === activeList.length - 1 ? 'border-neutral-200 text-neutral-300 cursor-not-allowed' : 'border-[#DCD4C9] text-[#18231C] hover:bg-[#ECE5DC]'
                                      }`}
                                      title="Mover a la derecha"
                                    >
                                      <ArrowRight className="w-3 h-3" />
                                    </button>

                                    {idx !== 0 && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          const updated = [...activeList];
                                          const selected = updated.splice(idx, 1)[0];
                                          updated.unshift(selected);
                                          if (activePhotoGalleryTab === 'men') {
                                            setProductForm((prev) => ({ ...prev, imagesMen: updated }));
                                          } else if (activePhotoGalleryTab === 'women') {
                                            setProductForm((prev) => ({ ...prev, imagesWomen: updated }));
                                          } else {
                                            setProductForm((prev) => ({ ...prev, images: updated, image: updated[0] }));
                                          }
                                        }}
                                        className="p-1 rounded-xs border border-[#DCD4C9] text-amber-600 hover:bg-amber-50 text-xs cursor-pointer"
                                        title="Hacer Portada"
                                      >
                                        <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                                      </button>
                                    )}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => {
                                      const removedUrl = activeList[idx];
                                      const cleanGeneral = (productForm.images || []).filter((u) => u !== removedUrl);
                                      const cleanMen = (productForm.imagesMen || []).filter((u) => u !== removedUrl);
                                      const cleanWomen = (productForm.imagesWomen || []).filter((u) => u !== removedUrl);
                                      const cleanByColor = { ...(productForm.imagesByColor || {}) };
                                      for (const [k, v] of Object.entries(cleanByColor)) {
                                        if (v === removedUrl) delete cleanByColor[k];
                                      }
                                      const nextMain = cleanGeneral[0] || cleanMen[0] || cleanWomen[0] || '';

                                      setProductForm((prev) => ({
                                        ...prev,
                                        images: cleanGeneral,
                                        imagesMen: cleanMen,
                                        imagesWomen: cleanWomen,
                                        imagesByColor: cleanByColor,
                                        image: nextMain,
                                      }));
                                    }}
                                    className="p-1 rounded-xs border border-red-200 text-red-600 hover:bg-red-50 text-xs cursor-pointer"
                                    title="Eliminar foto"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Firebase Error Notice if present */}
                  {firebaseErrorNotice && (
                    <div className="p-3 bg-red-50 border border-red-300 text-red-800 text-xs rounded-xs flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                        <span>{firebaseErrorNotice}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFirebaseErrorNotice(null)}
                        className="text-red-700 hover:text-red-900 font-bold text-xs"
                      >
                        ✕
                      </button>
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2 border-t border-[#DCD4C9]">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCreatingProduct(false);
                        setEditingProduct(null);
                      }}
                      className="px-3 py-1.5 rounded-xs border border-[#DCD4C9] text-xs font-semibold hover:bg-neutral-50"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-1.5 rounded-xs bg-[#18231C] text-white text-xs font-bold uppercase tracking-wider hover:bg-black flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5 text-emerald-400" />
                      Guardar Producto
                    </button>
                  </div>
                </form>
              )}

              {/* Products Table */}
              <div className="bg-white rounded-xs border border-[#DCD4C9] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#18231C] text-[#F5F2EC] uppercase tracking-wider text-[10px]">
                    <tr>
                      <th className="p-3">Imagen</th>
                      <th className="p-3">Código</th>
                      <th className="p-3">Nombre</th>
                      <th className="p-3">Categoría / Sección</th>
                      <th className="p-3 text-right">Precio Lista</th>
                      <th className="p-3 text-right">Precio Empresa</th>
                      <th className="p-3 text-center">Stock</th>
                      <th className="p-3 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#DCD4C9]">
                    {filteredProducts.map((p, pIdx) => (
                      <tr key={p.id || p.code || p.name || `p-row-${pIdx}`} className="hover:bg-[#FAF8F5]">
                        <td className="p-3">
                          <img
                            src={(p.image && p.image.trim()) || (p.images && p.images[0]) || '/logo.png'}
                            alt={p.name}
                            className="w-10 h-10 object-cover rounded-xs border border-[#DCD4C9]"
                            onError={(e) => { e.currentTarget.src = '/logo.png'; }}
                          />
                        </td>
                        <td className="p-3 font-mono text-[11px] text-[#6F6860]">{p.code}</td>
                        <td className="p-3">
                          <div className="font-bold text-[#18231C]">{p.name}</div>
                          <div className="flex flex-wrap gap-1 mt-1">
                            {p.isUnisex && (
                              <span className="text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200 px-1.5 py-0.2 rounded-xs">
                                Unisex
                              </span>
                            )}
                            {p.isCorporateOnly && (
                              <span className="text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200 px-1.5 py-0.2 rounded-xs">
                                Línea Industrial (Corp)
                              </span>
                            )}
                            {Boolean(p.specialSizeRanges && p.specialSizeRanges.length > 0) && (
                              <span className="text-[10px] font-bold bg-blue-100 text-blue-900 border border-blue-200 px-1.5 py-0.2 rounded-xs">
                                {p.specialSizeRanges?.length} Talles Especiales
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3 text-[#6F6860]">{p.category} · {p.section}</td>
                        <td className="p-3 text-right font-bold text-[#18231C]">
                          ${p.price.toLocaleString('es-AR')}
                        </td>
                        <td className="p-3 text-right font-bold text-blue-800">
                          ${(p.corporatePrice || 0).toLocaleString('es-AR')}
                        </td>
                        <td className="p-3 text-center">
                          <button
                            type="button"
                            onClick={() => handleToggleProductStock(p.id, p.inStock !== false)}
                            className={`px-2.5 py-1 rounded-xs text-[10px] font-bold uppercase tracking-wider transition-all cursor-pointer border ${
                              p.inStock !== false
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                                : 'bg-rose-50 text-rose-800 border-rose-300 hover:bg-rose-100'
                            }`}
                            title={p.inStock !== false ? 'En Stock (Visible en catálogo). Clic para marcar Sin Stock.' : 'Sin Stock (Oculto en catálogo). Clic para marcar En Stock.'}
                          >
                            {p.inStock !== false ? '● En Stock' : '○ Sin Stock'}
                          </button>
                        </td>
                        <td className="p-3 text-center">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct(p);
                                setStandardSizesInput(p.standardSizes || (Array.isArray(p.availableSizes) ? p.availableSizes.join(', ') : '38, 40, 42, 44, 46, 48'));
                                setFirebaseErrorNotice(null);
                                setNewPhotoUrl('');
                                setNewPhotoUrlMen('');
                                setNewPhotoUrlWomen('');
                                setProductForm({
                                  ...p,
                                  availableColors: Array.isArray(p.availableColors) ? [...p.availableColors] : [],
                                  availableSizes: Array.isArray(p.availableSizes) && p.availableSizes.length > 0 ? [...p.availableSizes] : ['CH', 'M', 'G', 'MG'],
                                  standardSizes: p.standardSizes || (Array.isArray(p.availableSizes) ? p.availableSizes.join(', ') : ''),
                                  promotionTag: p.promotionTag || '',
                                  isUnisex: Boolean(p.isUnisex),
                                  isCorporateOnly: Boolean(p.isCorporateOnly),
                                  specialSizeRanges: p.specialSizeRanges
                                    ? p.specialSizeRanges.map((r) => ({
                                        ...r,
                                        suffix: normalizeSpecialSuffix(r.suffix),
                                        sizes: resolveSpecialRangeSizes(r),
                                      }))
                                    : [],
                                  images: Array.isArray(p.images) && p.images.length > 0 ? [...p.images] : (p.image ? [p.image] : []),
                                  imagesMen: Array.isArray(p.imagesMen) ? [...p.imagesMen] : [],
                                  imagesWomen: Array.isArray(p.imagesWomen) ? [...p.imagesWomen] : [],
                                  imagesByColor: p.imagesByColor ? { ...p.imagesByColor } : {},
                                  inStock: p.inStock !== false,
                                });
                                setIsCreatingProduct(false);
                              }}
                              className="p-1 text-[#6F6860] hover:text-[#18231C]"
                              title="Editar producto"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (confirm(`¿Deseás eliminar y vaciar todas las fotos del producto "${p.name}"? Quedará limpio como plantilla sin fotos.`)) {
                                  const clearedProd: Product = {
                                    ...p,
                                    image: '',
                                    images: [],
                                    imagesMen: [],
                                    imagesWomen: [],
                                    imagesByColor: {},
                                  };
                                  try {
                                    await saveSingleFirestoreProduct(clearedProd);
                                  } catch (err) {
                                    console.warn('Error guardando en Firestore:', err);
                                  }
                                  const updatedList = products.map((item) => (item.id === p.id ? clearedProd : item));
                                  onUpdateProducts(updatedList);
                                  saveCatalogBackup(updatedList);
                                  triggerSaveNotice();
                                }
                              }}
                              className="p-1 text-[#6F6860] hover:text-amber-600 transition-colors"
                              title="Vaciar / Eliminar todas las fotos de este producto"
                            >
                              <ImageOff className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteProduct(p.id, p.code, p.name)}
                              className="p-1 text-[#6F6860] hover:text-red-600"
                              title="Eliminar producto"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* TAB 7: SUCURSALES */}
          {activeTab === 'branches' && (
            <div className="p-4 sm:p-6 space-y-6">
              {/* Header Action Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[#DCD4C9]">
                <div>
                  <h3 className="font-display text-base sm:text-lg uppercase tracking-wider text-[#18231C]">
                    PUNTOS DE VENTA & SUCURSALES ({branches.length})
                  </h3>
                  <p className="text-xs text-[#6F6860] mt-0.5">
                    Administrá locales en Gran Mendoza y elegí cuál es la <strong>Casa Central</strong>. La sucursal marcada como Casa Central (por defecto <strong>Ciudad de Mendoza</strong>) tiene acceso global a todos los Seguimientos, Visitas y Calendario de Gestión.
                  </p>
                </div>

                <button
                  id="btn-add-branch"
                  type="button"
                  onClick={() => {
                    setEditingBranch(null);
                    setBranchHoursEffectiveFrom(getTodayLocalIso());
                    setBranchForm({
                      name: '',
                      address: '',
                      city: 'Gran Mendoza',
                      phone: '',
                      whatsappNumber: '',
                      openingHours: 'Lunes a Viernes de 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30',
                      mapUrl: '',
                      isPrimary: branches.length === 0,
                    });
                    setIsCreatingBranch(true);
                  }}
                  style={{
                    backgroundColor: theme.accentColor || '#FDB813',
                    color: theme.buttonTextColor || '#18231C'
                  }}
                  className="px-4 py-2 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center gap-2 shadow-xs hover:brightness-110 transition-all cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Agregar Nueva Sucursal
                </button>
              </div>

              {/* Add / Edit Branch Form Modal / Drawer */}
              {(isCreatingBranch || editingBranch) && (
                <form
                  onSubmit={handleSaveBranch}
                  className="bg-white p-5 sm:p-6 rounded-xs border-2 border-[#18231C] shadow-lg space-y-4 animate-fadeIn"
                >
                  <div className="flex items-center justify-between border-b border-[#DCD4C9] pb-3">
                    <h4 className="font-bold text-sm text-[#18231C] uppercase tracking-wider flex items-center gap-2">
                      <Building2 className="w-4 h-4" style={{ color: theme.accentColor || '#FDB813' }} />
                      {editingBranch ? `Editar Sucursal: ${editingBranch.name}` : 'Nueva Sucursal en Gran Mendoza'}
                    </h4>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBranch(null);
                        setIsCreatingBranch(false);
                      }}
                      className="text-neutral-400 hover:text-neutral-700 p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        Nombre del Local *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="ej: Pampero Luján de Cuyo / Pampero San Martín"
                        value={branchForm.name || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        Ciudad / Departamento *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="ej: Luján de Cuyo, Mendoza"
                        value={branchForm.city || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, city: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        Dirección Completa *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="ej: San Martín 850"
                        value={branchForm.address || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        Teléfono de Atención
                      </label>
                      <input
                        type="text"
                        placeholder="ej: 261 498-1234"
                        value={branchForm.phone || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        WhatsApp de Ventas
                      </label>
                      <input
                        type="text"
                        placeholder="ej: +54 9 261 527-6713"
                        value={branchForm.whatsappNumber || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, whatsappNumber: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        Horarios de Atención
                      </label>
                      <input
                        type="text"
                        placeholder="ej: Lunes a Viernes 08:30 a 13:00 y 16:30 a 20:30, Sábados 09:00 a 13:30"
                        value={branchForm.openingHours || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, openingHours: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                      {(() => {
                        const parsedPreview = parseBranchOpeningHours({
                          id: branchForm.id || 'preview',
                          name: branchForm.name || 'Sucursal',
                          address: branchForm.address || '',
                          phone: branchForm.phone || '',
                          openingHours: branchForm.openingHours || '',
                        } as BranchLocation);
                        const weekdayText =
                          parsedPreview.isSplitShift &&
                          parsedPreview.morningShift &&
                          parsedPreview.afternoonShift
                            ? `${parsedPreview.morningShift.start}–${parsedPreview.morningShift.end} y ${parsedPreview.afternoonShift.start}–${parsedPreview.afternoonShift.end} (cortado)`
                            : `${parsedPreview.fullShift.start}–${parsedPreview.fullShift.end} (corrido)`;
                        const satText = parsedPreview.saturdayShift
                          ? parsedPreview.isSaturdaySplitShift && parsedPreview.saturdaySecondShift
                            ? `${parsedPreview.saturdayShift.start}–${parsedPreview.saturdayShift.end} y ${parsedPreview.saturdaySecondShift.start}–${parsedPreview.saturdaySecondShift.end}`
                            : `${parsedPreview.saturdayShift.start}–${parsedPreview.saturdayShift.end}`
                          : 'Cerrado';
                        return (
                          <div
                            data-testid="branch-hours-sync-preview"
                            className="mt-2 px-3 py-2 bg-[#FAF8F5] border border-[#DCD4C9] rounded-xs text-[11px] text-[#4A453F] flex flex-wrap items-center justify-between gap-2"
                          >
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="font-bold text-[#18231C] uppercase text-[10px] tracking-wider">
                                Sincronización RRHH:
                              </span>
                              <span>
                                <strong>Lun–Vie:</strong>{' '}
                                <span className="font-mono text-[#18231C]">{weekdayText}</span>
                              </span>
                              <span>
                                <strong>Sáb:</strong>{' '}
                                <span className="font-mono text-[#18231C]">{satText}</span>
                              </span>
                              <span className="font-mono font-bold text-[#B9522F]">
                                {parsedPreview.effectiveWeekdayHours} hs/día
                              </span>
                            </div>
                            <span className="text-[10px] text-[#6F6860]">
                              Solo aplica desde la fecha elegida en adelante (nunca retroactivo).
                            </span>
                          </div>
                        );
                      })()}

                      {editingBranch && (() => {
                        const todayIso = getTodayLocalIso();
                        const nextMonthIso = getNextMonthFirstIso();
                        const upcoming = getUpcomingBranchHoursChange(editingBranch, todayIso);
                        return (
                          <div className="mt-2 p-2.5 bg-amber-50/70 border border-amber-200 rounded-xs space-y-2 text-[11px]">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-[#18231C]">
                                Vigencia del cambio de horario (hacia adelante):
                              </span>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setBranchHoursEffectiveFrom(todayIso)}
                                  className={`px-2 py-0.5 rounded-xs border text-[10px] font-bold cursor-pointer transition-colors ${
                                    branchHoursEffectiveFrom === todayIso
                                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                                      : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:border-[#18231C]'
                                  }`}
                                >
                                  Desde hoy ({todayIso})
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setBranchHoursEffectiveFrom(nextMonthIso)}
                                  className={`px-2 py-0.5 rounded-xs border text-[10px] font-bold cursor-pointer transition-colors ${
                                    branchHoursEffectiveFrom === nextMonthIso
                                      ? 'bg-[#18231C] text-[#FDB813] border-[#18231C]'
                                      : 'bg-white text-[#4A453F] border-[#DCD4C9] hover:border-[#18231C]'
                                  }`}
                                >
                                  Desde mes próximo ({nextMonthIso})
                                </button>
                                <input
                                  type="date"
                                  aria-label="Fecha de vigencia del horario de sucursal"
                                  value={branchHoursEffectiveFrom}
                                  onChange={(e) => {
                                    if (e.target.value) setBranchHoursEffectiveFrom(e.target.value);
                                  }}
                                  className="px-2 py-0.5 bg-white border border-[#DCD4C9] rounded-xs font-mono text-[11px] font-bold text-[#18231C]"
                                />
                              </div>
                            </div>
                            <p className="text-[10px] text-[#5C534A]">
                              Los días y meses anteriores a <strong className="font-mono">{branchHoursEffectiveFrom}</strong> quedan congelados con el horario previo para proteger liquidaciones y estadísticas pasadas.
                            </p>
                            {upcoming && (
                              <div className="text-[10px] text-amber-900 bg-white/80 border border-amber-200 px-2 py-1 rounded-xs">
                                <strong>Cambio programado actual:</strong> desde{' '}
                                <span className="font-mono font-bold">{upcoming.effectiveFrom}</span> →{' '}
                                {upcoming.openingHours}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    <div className="md:col-span-2">
                      <label className="block text-xs font-bold text-[#4A453F] mb-1 uppercase tracking-wider">
                        Enlace a Google Maps (URL)
                      </label>
                      <input
                        type="url"
                        placeholder="ej: https://maps.google.com/?q=..."
                        value={branchForm.mapUrl || ''}
                        onChange={(e) => setBranchForm({ ...branchForm, mapUrl: e.target.value })}
                        className="w-full px-3 py-2 border border-[#DCD4C9] rounded-xs text-xs text-[#18231C] focus:outline-none focus:border-[#FDB813]"
                      />
                    </div>

                    <div className="flex items-center pt-5">
                      <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-[#18231C]">
                        <input
                          type="checkbox"
                          checked={Boolean(branchForm.isPrimary)}
                          onChange={(e) => setBranchForm({ ...branchForm, isPrimary: e.target.checked })}
                          className="w-4 h-4 rounded"
                          style={{ accentColor: theme.accentColor || '#FDB813' }}
                        />
                        <span>¿Es Casa Central / Sucursal Principal?</span>
                      </label>
                    </div>
                  </div>

                  <div className="flex justify-end gap-2 pt-4 border-t border-[#DCD4C9]">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBranch(null);
                        setIsCreatingBranch(false);
                      }}
                      className="px-4 py-2 rounded-xs border border-[#DCD4C9] text-xs font-semibold text-[#6F6860] hover:bg-neutral-100"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      style={{
                        backgroundColor: theme.primaryColor || '#18231C',
                        color: '#FFFFFF'
                      }}
                      className="px-6 py-2 rounded-xs text-xs font-bold uppercase tracking-wider hover:brightness-110 shadow-xs"
                    >
                      {editingBranch ? 'Actualizar Sucursal' : 'Guardar Sucursal'}
                    </button>
                  </div>
                </form>
              )}

              {/* Branches Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {(() => {
                  const activeHq = resolveHeadquartersBranch(branches);
                  return branches.map((b) => {
                    const isCurrentHq = activeHq?.id === b.id || activeHq?.name === b.name;
                    return (
                      <div
                        key={b.id}
                        style={{ borderColor: isCurrentHq ? '#18231C' : (theme.cardBorderColor || '#DCD4C9') }}
                        className={`bg-white p-5 rounded-xs border space-y-3 shadow-xs hover:shadow-md transition-shadow ${
                          isCurrentHq ? 'ring-1 ring-[#FDB813]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-[#DCD4C9] pb-2.5 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Building2 className="w-4 h-4" style={{ color: theme.iconColor || theme.accentColor || '#FDB813' }} />
                            <h4 className="font-bold text-sm text-[#18231C] uppercase tracking-wider">{b.name}</h4>
                          </div>
                          {isCurrentHq ? (
                            <span
                              style={{ backgroundColor: theme.primaryColor || '#18231C' }}
                              className="text-[10px] uppercase font-bold text-[#FDB813] px-2.5 py-0.5 rounded-xs tracking-wider"
                            >
                              ★ Casa Central · Vista Global Gestión
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetAsHeadquarters(b.id)}
                              className="text-[10px] uppercase font-bold text-[#18231C] bg-[#FAF8F5] hover:bg-[#FDB813] border border-[#DCD4C9] hover:border-[#18231C] px-2.5 py-0.5 rounded-xs tracking-wider transition-colors cursor-pointer"
                              title="Designar esta sucursal como Casa Central con acceso global en Seguimientos y Visitas"
                            >
                              Designar Casa Central
                            </button>
                          )}
                        </div>

                        <div className="space-y-2 text-xs text-[#6F6860]">
                          <p className="flex items-center gap-2 text-[#18231C] font-semibold">
                            <MapPin className="w-3.5 h-3.5 shrink-0" style={{ color: theme.iconColor || theme.accentColor || '#FDB813' }} />
                            {b.address}, {b.city}
                          </p>
                          {b.phone && (
                            <p className="flex items-center gap-2">
                              <Phone className="w-3.5 h-3.5 text-[#6F6860] shrink-0" />
                              Tel: <strong>{b.phone}</strong>
                            </p>
                          )}
                          {b.whatsappNumber && (
                            <p className="flex items-center gap-2">
                              <MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                              WhatsApp: <strong>{b.whatsappNumber}</strong>
                            </p>
                          )}
                          <p className="flex items-start gap-2">
                            <Clock className="w-3.5 h-3.5 text-[#6F6860] shrink-0 mt-0.5" />
                            <span>Horario: {b.openingHours || b.hours || 'Sin definir'}</span>
                          </p>
                          {(() => {
                            const upcoming = getUpcomingBranchHoursChange(b, getTodayLocalIso());
                            if (!upcoming) return null;
                            return (
                              <p className="flex items-start gap-2 text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xs px-2 py-1">
                                <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" />
                                <span>
                                  <strong>Desde {upcoming.effectiveFrom}:</strong> {upcoming.openingHours}
                                </span>
                              </p>
                            );
                          })()}
                        </div>

                        <div className="pt-3 border-t border-[#DCD4C9] flex items-center justify-between">
                          {b.mapUrl ? (
                            <a
                              href={b.mapUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[11px] font-bold text-neutral-600 hover:text-neutral-900 flex items-center gap-1 uppercase tracking-wider underline"
                            >
                              <ExternalLink className="w-3 h-3" /> Ver Mapa
                            </a>
                          ) : <span />}

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingBranch(b);
                                setBranchHoursEffectiveFrom(getTodayLocalIso());
                                setBranchForm({
                                  ...b,
                                  isPrimary: isCurrentHq,
                                  openingHours: b.openingHours || b.hours || '',
                                });
                                setIsCreatingBranch(false);
                              }}
                              className="px-3 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] text-[#18231C] text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1 cursor-pointer border border-[#DCD4C9]"
                            >
                              <Edit3 className="w-3.5 h-3.5" style={{ color: theme.accentColor || '#FDB813' }} />
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteBranch(b.id)}
                              className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold uppercase tracking-wider rounded-xs flex items-center gap-1 cursor-pointer border border-red-200"
                              title="Eliminar sucursal"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {/* TAB 8: VENDEDORES Y CUENTAS CREADAS (FUSIONADO) */}
          {activeTab === 'users' && (
            <AdminUsersTab
              triggerSaveNotice={triggerSaveNotice}
              branches={branches}
              userSession={userSession}
            />
          )}

          {/* TAB: RRHH, LEGAJOS, HORARIOS Y VACACIONES */}
          {activeTab === 'rrhh_admin' && (
            <AdminRRHHTab
              userSession={userSession}
              branches={branches}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: PERMISOS DEL CRM */}
          {activeTab === 'permissions' && (
            <AdminPermissionsTab
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: EDITAR GESTIÓN (COLUMNAS KANBAN) */}
          {activeTab === 'kanban_config' && (
            <AdminKanbanConfigTab
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: VENTA, TABLEROS, BOTONES & CÓDIGOS DRAGONFISH */}
          {activeTab === 'sales_studio' && (
            <AdminSalesStudioTab
              branches={branches}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: AUDITOR DE CIERRES DRAGONFISH */}
          {activeTab === 'closing_auditor' && (
            <AdminClosingAuditorTab
              branches={branches}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: CALENDARIO, FERIADOS Y ACTIVACIÓN CENTRAL DE BANNERS */}
          {activeTab === 'calendar' && (
            <AdminCalendarTab
              promotions={promotions}
              onUpdatePromotions={onUpdatePromotions}
              setPromotions={setPromotions}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: CAJA CHICA & CATEGORÍAS DE COSTOS (FIJO / VARIABLE) */}
          {activeTab === 'cost_categories' && (
            <AdminCostCategoriesTab
              triggerSaveNotice={triggerSaveNotice}
              branches={branches}
              updatedBy={userSession?.name || userSession?.email || 'Administrador'}
            />
          )}

          {/* TAB: FÓRMULAS & REGLAS DE PRECIOS */}
          {activeTab === 'pricing_formulas' && (
            <AdminPricingFormulasTab
              userSession={userSession}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: PROVEEDORES, FLETES & PARÁMETROS DE COSTOS */}
          {activeTab === 'supplier_cost_profiles' && (
            <AdminSupplierCostProfilesTab
              branches={branches}
              userSession={userSession}
            />
          )}

          {/* TAB: FINANZAS — TARJETAS, MERCADO PAGO & COMISIONES */}
          {activeTab === 'finance_gateways' && (
            <AdminFinanceGatewaysTab
              branches={branches}
              userSession={userSession}
            />
          )}

          {/* TAB: CONTABILIDAD — PLAN DE CUENTAS */}
          {activeTab === 'accounting_chart' && (
            <AdminAccountingConfigTab
              branches={branches}
              userSession={userSession}
            />
          )}

          {/* TAB: CONFIGURACIÓN PORTAL DE TALLES */}
          {activeTab === 'sizing_portal' && (
            <AdminSizingPortalConfigTab
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB: CONFIGURACIÓN ARMADOR DE UNIFORMES */}
          {activeTab === 'uniform_simulator' && (
            <AdminUniformSimulatorConfigTab
              triggerSaveNotice={triggerSaveNotice}
              products={products}
            />
          )}

          {/* TAB 9: GESTIÓN DE COLORES & TALLES */}
          {activeTab === 'variants' && (
            <AdminVariantsTab
              products={products}
              categories={currentHierarchy}
              onUpdateProducts={onUpdateProducts}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 10: BANDEJA DE COTIZACIONES */}
          {activeTab === 'quotes' && (
            <AdminQuotesTab />
          )}

          {/* TAB 11: SEGURIDAD & CLAVES (EXCLUSIVO ADMINISTRADOR MAESTRO) */}
          {activeTab === 'security' && isMasterOwner && (
            <AdminSecurityTab
              triggerSaveNotice={triggerSaveNotice}
              userSession={userSession}
              onOpenDataReset={isMasterOwner ? () => setActiveTab('data_reset') : undefined}
            />
          )}

          {/* TAB 11B: REINICIAR DATOS POR MÓDULO (EXCLUSIVO PROPIETARIO) */}
          {activeTab === 'data_reset' && isMasterOwner && (
            <AdminDataResetTab
              userSession={userSession}
              triggerSaveNotice={triggerSaveNotice}
            />
          )}

          {/* TAB 13: MÉTRICAS & BÚSQUEDAS */}
          {activeTab === 'analytics' && (
            <AdminAnalyticsTab />
          )}

          {/* TAB 15: CONFIGURACIÓN DE NOTIFICACIONES */}
          {activeTab === 'notifications' && (
            <AdminNotificationsTab
              triggerSaveNotice={triggerSaveNotice}
              userSession={userSession}
            />
          )}

          {/* TAB 16: REGISTRO DE AUDITORÍA (EXCLUSIVO ADMIN) */}
          {activeTab === 'audit_logs' && (
            <AdminAuditLogsTab />
          )}

        </div>
      </div>

      {/* Bulk Excel / Google Sheets Import Modal */}
      <AdminBulkExcelImportModal
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        existingProducts={products}
        onImportSuccess={(newCatalog) => {
          onUpdateProducts(newCatalog);
          triggerSaveNotice();
        }}
      />

      {/* Previsualización y Eliminación de Fondo (Exclusivo Productos) */}
      <ProductImageBgModal
        isOpen={Boolean(pendingBgRemoval && pendingBgRemoval.files.length > 0)}
        files={pendingBgRemoval?.files || []}
        onCancel={() => setPendingBgRemoval(null)}
        onConfirm={(approvedFiles) => {
          const current = pendingBgRemoval;
          setPendingBgRemoval(null);
          if (current?.replaceUrl && approvedFiles.length > 0) {
            handleReplaceExistingPhotoWithFile(current.replaceUrl, approvedFiles[0]);
          } else {
            handleUploadPhotos(approvedFiles, current?.scope || 'auto');
          }
        }}
      />
      <SystemUpdatesModal
        open={isUpdatesModalOpen}
        onClose={() => setIsUpdatesModalOpen(false)}
        userSession={userSession}
      />
    </div>
  );
};
