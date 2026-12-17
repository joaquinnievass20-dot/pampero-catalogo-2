import React, { useMemo, useState } from 'react';
import {
  CompanyLogoSpec,
  ContactCategory,
  CRMContactRecord,
  ThemeConfig,
  UserSession,
} from '../../types';
import {
  deleteCRMContact,
  saveCRMContact,
} from '../../services/firebase';
import { branchMatches } from '../../utils/rrhhBranches';
import {
  ensureBranchOperatorSession,
  isBranchAccountSession,
  resolveActorDisplayName,
  useIndividualCollaborators,
} from '../../utils/staffHelpers';
import {
  UnifiedDirectoryEntry,
  useUnifiedDirectory,
} from '../../utils/useUnifiedDirectory';
import {
  DashboardHubSectionKey,
  hasCostsAccess,
  hasDashboardsAccess,
} from '../../utils/permissions';
import { isColorDark } from '../../context/ThemeContext';
import { resolveUnifiedSidebarPalette } from '../../utils/sidebarTheme';
import { PamperoLogo } from '../PamperoLogo';
import { applyOrderedFilter } from '../../utils/customOrderHelpers';
import { CustomActionButtonsBar } from '../CustomActionButtonsBar';
import {
  ArrowLeft,
  BarChart3,
  Building2,
  Check,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  FileText,
  Landmark,
  Layers,
  Mail,
  MapPin,
  Menu,
  MessageCircle,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  Plus,
  Search,
  Trash2,
  Truck,
  Upload,
  User,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { QuickTaskSidebarButton, useVisualEditor } from '../shared/VisualEditorContext';
import { InternalHeaderActions } from '../shared/InternalHeaderActions';

interface ContactsHubViewProps {
  userSession: UserSession | null;
  theme?: ThemeConfig;
  onClose: () => void;
  onOpenDashboards?: (section?: DashboardHubSectionKey) => void;
  onOpenCosts?: () => void;
}

const CATEGORY_META: Record<
  ContactCategory,
  { label: string; badgeClass: string; icon: React.ComponentType<{ className?: string }> }
> = {
  colaborador: {
    label: 'Colaboradores',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    icon: Users,
  },
  cliente: {
    label: 'Clientes / Empresas',
    badgeClass: 'bg-blue-50 text-blue-800 border-blue-200',
    icon: Building2,
  },
  proveedor: {
    label: 'Proveedores',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
    icon: Truck,
  },
  cuenta_importante: {
    label: 'Cuentas Importantes',
    badgeClass: 'bg-purple-50 text-purple-900 border-purple-200',
    icon: Landmark,
  },
};

const IMPORTANT_SUBCATEGORIES = [
  'ARCA (AFIP)',
  'ATM Mendoza',
  'Proveedor del Estado',
  'Banco / Entidad Financiera',
  'Servicio (Luz / Gas / Agua / Internet)',
  'Estudio Contable / Jurídico',
  'Municipalidad / Organismo',
  'Otro Organismo / Cuenta Clave',
];

export const ContactsHubView: React.FC<ContactsHubViewProps> = ({
  userSession,
  theme,
  onClose,
  onOpenDashboards,
  onOpenCosts,
}) => {
  const {
    entries: unifiedList,
    configuredBranchNames,
  } = useUnifiedDirectory();
  const { employees: staffEmployees, activeOperator } = useIndividualCollaborators();
  const { getElementOverride, isEditMode, selectElement } = useVisualEditor();
  const contactsSidebarOv = getElementOverride('contacts.sidebar');
  const contactsHeaderOv = getElementOverride('contacts.header');
  const isBranchPC = isBranchAccountSession(userSession, staffEmployees);
  const operatorName = resolveActorDisplayName(userSession, activeOperator, staffEmployees);

  const [categoryFilter, setCategoryFilter] = useState<'todos' | ContactCategory>('todos');
  const [branchFilter, setBranchFilter] = useState<string>('todos');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isDesktopSidebarCollapsed, setIsDesktopSidebarCollapsed] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CRMContactRecord | null>(null);

  // Modal Form fields
  const [formCategory, setFormCategory] = useState<ContactCategory>('cuenta_importante');
  const [formSubCategory, setFormSubCategory] = useState('ARCA (AFIP)');
  const [formName, setFormName] = useState('');
  const [formCompanyOrOrg, setFormCompanyOrOrg] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formWhatsapp, setFormWhatsapp] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formCuitOrDni, setFormCuitOrDni] = useState('');
  const [formBranch, setFormBranch] = useState('Todas');
  const [formAddress, setFormAddress] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Ficha Técnica de Logo (solo para contactos de Empresa)
  const [logoModalEntry, setLogoModalEntry] = useState<UnifiedDirectoryEntry | null>(null);
  const [logoTechnique, setLogoTechnique] = useState('Bordado');
  const [logoMaterial, setLogoMaterial] = useState('');
  const [logoDimensions, setLogoDimensions] = useState('');
  const [logoPlacement, setLogoPlacement] = useState('');
  const [logoColors, setLogoColors] = useState('');
  const [logoMatrixCode, setLogoMatrixCode] = useState('');
  const [logoEstimatedCost, setLogoEstimatedCost] = useState('');
  const [logoNotes, setLogoNotes] = useState('');
  const [logoPdfUrl, setLogoPdfUrl] = useState<string | undefined>(undefined);
  const [logoPdfName, setLogoPdfName] = useState<string | undefined>(undefined);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [isSavingLogo, setIsSavingLogo] = useState(false);

  const isCompanyContact = (row: UnifiedDirectoryEntry): boolean => {
    if (row.category !== 'cliente') return false;
    const sub = (row.subCategory || '').trim().toLowerCase();
    if (sub === 'consumidor final' || sub === 'particular') return false;
    return true;
  };

  const openLogoSpecModal = (row: UnifiedDirectoryEntry) => {
    const spec = row.logoSpec || row.editableRecord?.logoSpec;
    setLogoModalEntry(row);
    setLogoTechnique(spec?.technique || 'Bordado');
    setLogoMaterial(spec?.material || '');
    setLogoDimensions(spec?.dimensions || '');
    setLogoPlacement(spec?.placement || '');
    setLogoColors(spec?.colors || '');
    setLogoMatrixCode(spec?.stitchOrMatrixCode || '');
    setLogoEstimatedCost(spec?.estimatedUnitCost ? String(spec.estimatedUnitCost) : '');
    setLogoNotes(spec?.notes || '');
    setLogoPdfUrl(spec?.pdfUrl);
    setLogoPdfName(spec?.pdfName);
    setLogoError(null);
  };

  const handleLogoPdfChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setLogoError('Seleccioná un archivo en formato PDF.');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setLogoError('El PDF del logo no debe superar los 10MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setLogoPdfUrl(reader.result as string);
      setLogoPdfName(file.name);
      setLogoError(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSaveLogoSpec = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!logoModalEntry) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para guardar la Ficha de Logo de la empresa.'
    );
    if (!auth.ok) return;

    setIsSavingLogo(true);
    setLogoError(null);
    try {
      const verifiedActor =
        (isBranchPC && auth.operatorName) ||
        resolveActorDisplayName(userSession, activeOperator, staffEmployees);

      const hasAnyLogoData = Boolean(
        logoTechnique.trim() ||
          logoMaterial.trim() ||
          logoDimensions.trim() ||
          logoPlacement.trim() ||
          logoColors.trim() ||
          logoMatrixCode.trim() ||
          Number(logoEstimatedCost) > 0 ||
          logoNotes.trim() ||
          logoPdfUrl
      );

      const nextLogoSpec: CompanyLogoSpec | undefined = hasAnyLogoData
        ? {
            technique: logoTechnique.trim() || undefined,
            material: logoMaterial.trim() || undefined,
            dimensions: logoDimensions.trim() || undefined,
            placement: logoPlacement.trim() || undefined,
            colors: logoColors.trim() || undefined,
            stitchOrMatrixCode: logoMatrixCode.trim() || undefined,
            estimatedUnitCost:
              logoEstimatedCost.trim() && Number(logoEstimatedCost) > 0
                ? Number(logoEstimatedCost)
                : undefined,
            notes: logoNotes.trim() || undefined,
            pdfUrl: logoPdfUrl,
            pdfName: logoPdfName,
            updatedAt: new Date().toISOString(),
            updatedBy: verifiedActor,
          }
        : undefined;

      const baseRec = logoModalEntry.editableRecord;
      const payload: CRMContactRecord = {
        id: baseRec?.id || '',
        category: 'cliente',
        subCategory: baseRec?.subCategory || logoModalEntry.subCategory || 'Empresa',
        name: baseRec?.name || logoModalEntry.name,
        companyOrOrg: baseRec?.companyOrOrg || logoModalEntry.companyOrOrg || logoModalEntry.name,
        phone: baseRec?.phone || logoModalEntry.phone,
        whatsapp: baseRec?.whatsapp || logoModalEntry.whatsapp,
        email: baseRec?.email || logoModalEntry.email,
        cuitOrDni: baseRec?.cuitOrDni || logoModalEntry.cuitOrDni,
        branch: baseRec?.branch || logoModalEntry.branch || 'Todas',
        address: baseRec?.address || logoModalEntry.address,
        notes: baseRec?.notes || logoModalEntry.notes,
        logoSpec: nextLogoSpec,
        createdBy: baseRec?.createdBy || verifiedActor,
        createdAt: baseRec?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      await saveCRMContact(payload);
      setLogoModalEntry(null);
    } catch (err) {
      console.error('Error guardando Ficha de Logo:', err);
      setLogoError('No se pudo guardar la ficha de logo. Intentá nuevamente.');
    } finally {
      setIsSavingLogo(false);
    }
  };

  const countsByCategory = useMemo(() => {
    const counts: Record<string, number> = {
      todos: unifiedList.length,
      colaborador: 0,
      cliente: 0,
      proveedor: 0,
      cuenta_importante: 0,
    };
    unifiedList.forEach((r) => {
      counts[r.category] = (counts[r.category] || 0) + 1;
    });
    return counts;
  }, [unifiedList]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedList.filter((r) => {
      if (categoryFilter !== 'todos' && r.category !== categoryFilter) return false;
      if (branchFilter !== 'todos') {
        if (!r.branch || r.branch === 'Todas') {
          // Mostrar contactos transversales cuando no pertenecen a una única sucursal
        } else if (!branchMatches(r.branch, branchFilter)) {
          return false;
        }
      }
      if (q) {
        const hay = [
          r.name,
          r.companyOrOrg,
          r.subCategory,
          r.phone,
          r.whatsapp,
          r.email,
          r.cuitOrDni,
          r.branch,
          r.address,
          r.notes,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedList, categoryFilter, branchFilter, searchQuery]);

  const openNewModal = (defaultCat: ContactCategory = 'cuenta_importante') => {
    setEditingRecord(null);
    setFormCategory(defaultCat);
    setFormSubCategory(defaultCat === 'cuenta_importante' ? 'ARCA (AFIP)' : '');
    setFormName('');
    setFormCompanyOrOrg('');
    setFormPhone('');
    setFormWhatsapp('');
    setFormEmail('');
    setFormCuitOrDni('');
    setFormBranch('Todas');
    setFormAddress('');
    setFormNotes('');
    setShowModal(true);
  };

  const openEditOrPromoteModal = (row: UnifiedDirectoryEntry) => {
    setEditingRecord(row.editableRecord || null);
    setFormCategory(row.category);
    setFormSubCategory(row.subCategory || '');
    setFormName(row.name || '');
    setFormCompanyOrOrg(row.companyOrOrg || '');
    setFormPhone(row.phone || '');
    setFormWhatsapp(row.whatsapp || '');
    setFormEmail(row.email || '');
    setFormCuitOrDni(row.cuitOrDni || '');
    setFormBranch(row.branch || 'Todas');
    setFormAddress(row.address || '');
    setFormNotes(row.notes || '');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formName.trim()) return;
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para guardar este contacto.'
    );
    if (!auth.ok) return;

    setIsSaving(true);
    const verifiedActor =
      (isBranchPC && auth.operatorName) ||
      resolveActorDisplayName(userSession, activeOperator, staffEmployees);
    const payload: CRMContactRecord = {
      id: editingRecord?.id || '',
      category: formCategory,
      subCategory: formSubCategory.trim() || undefined,
      name: formName.trim(),
      companyOrOrg: formCompanyOrOrg.trim() || undefined,
      phone: formPhone.trim() || undefined,
      whatsapp: formWhatsapp.trim() || undefined,
      email: formEmail.trim() || undefined,
      cuitOrDni: formCuitOrDni.trim() || undefined,
      branch: formBranch,
      address: formAddress.trim() || undefined,
      notes: formNotes.trim() || undefined,
      logoSpec: editingRecord?.logoSpec,
      createdBy: editingRecord?.createdBy || verifiedActor,
      createdAt: editingRecord?.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await saveCRMContact(payload);
    setIsSaving(false);
    setShowModal(false);
  };

  const handleDelete = async (rec: CRMContactRecord) => {
    const auth = await ensureBranchOperatorSession(
      userSession,
      staffEmployees,
      'Validá tu contraseña de colaborador para eliminar este contacto.'
    );
    if (!auth.ok) return;
    setConfirmDeleteId(null);
    await deleteCRMContact(rec.id);
  };

  const copyValue = (key: string, val?: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const st = theme?.siteTexts || theme?.screenTexts;
  const pageBg = theme?.contactsPageBgColor || '#F5F2EC';
  const sb = resolveUnifiedSidebarPalette(theme);
  const sidebarBg = sb.bg;
  const isSidebarDark = sb.isDark;
  const sidebarText = sb.text;
  const sidebarAccent = sb.accent;
  const sidebarActiveBg = theme?.contactsActiveTabBg || sb.activeBg;
  const sidebarActiveText = theme?.contactsActiveTabText || sidebarAccent;
  const headerBg = theme?.contactsHeaderBgColor || '#FFFFFF';
  const headerIsDark = isColorDark(headerBg);
  const headerText = theme?.contactsHeaderTextColor || (headerIsDark ? '#F5F2EC' : '#18231C');
  const headerSub = theme?.contactsHeaderSubColor || (headerIsDark ? '#DCD4C9' : '#6F6860');
  const cardBg = theme?.contactsCardBgColor || '#FFFFFF';
  const cardBorder = theme?.contactsCardBorderColor || '#DCD4C9';
  const btnBg = theme?.contactsButtonBg || '#18231C';
  const btnText = theme?.contactsButtonTextColor || '#FDB813';
  const contactsModuleTitle = st?.contactsTitle || st?.crmContactsTitle || 'CONTACTOS';
  const contactsModuleSubtitle = st?.contactsSubtitle || st?.crmContactsSubtitle || 'Directorio Unificado';

  const categoryNavItems = useMemo(() => {
    const raw: Array<{
      id: 'todos' | ContactCategory;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      count: number;
    }> = [
      {
        id: 'todos',
        label: st?.contactsTabTodosText || 'Todos los Contactos',
        icon: Layers,
        count: countsByCategory.todos || 0,
      },
      {
        id: 'colaborador',
        label: st?.contactsTabColaboradoresText || CATEGORY_META.colaborador.label,
        icon: CATEGORY_META.colaborador.icon,
        count: countsByCategory.colaborador || 0,
      },
      {
        id: 'cliente',
        label: st?.contactsTabClientesText || CATEGORY_META.cliente.label,
        icon: CATEGORY_META.cliente.icon,
        count: countsByCategory.cliente || 0,
      },
      {
        id: 'proveedor',
        label: st?.contactsTabProveedoresText || CATEGORY_META.proveedor.label,
        icon: CATEGORY_META.proveedor.icon,
        count: countsByCategory.proveedor || 0,
      },
      {
        id: 'cuenta_importante',
        label: st?.contactsTabCuentasText || CATEGORY_META.cuenta_importante.label,
        icon: CATEGORY_META.cuenta_importante.icon,
        count: countsByCategory.cuenta_importante || 0,
      },
    ];
    return applyOrderedFilter(
      raw,
      (item) => item.id,
      theme?.contactsTabOrder,
      theme?.contactsHiddenTabs
    );
  }, [
    st?.contactsTabTodosText,
    st?.contactsTabColaboradoresText,
    st?.contactsTabClientesText,
    st?.contactsTabProveedoresText,
    st?.contactsTabCuentasText,
    countsByCategory,
    theme?.contactsTabOrder,
    theme?.contactsHiddenTabs,
  ]);

  React.useEffect(() => {
    if (categoryNavItems.length > 0 && !categoryNavItems.some((i) => i.id === categoryFilter)) {
      setCategoryFilter(categoryNavItems[0].id);
    }
  }, [categoryFilter, categoryNavItems]);

  const activeCategoryMeta =
    categoryNavItems.find((i) => i.id === categoryFilter) ||
    categoryNavItems[0] || { label: st?.contactsTabTodosText || 'Todos los Contactos', icon: Layers };
  const ActiveIcon = activeCategoryMeta.icon;

  const canOpenDashboard = Boolean(onOpenDashboards) && hasDashboardsAccess(userSession);
  const canOpenCostsModule = Boolean(onOpenCosts) && hasCostsAccess(userSession);

  return (
    <div
      style={{ backgroundColor: pageBg }}
      className="h-screen w-full overflow-hidden flex font-sans text-[#18231C]"
    >
      {/* Mobile Sidebar Backdrop */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="fixed inset-0 bg-black/50 z-40 md:hidden backdrop-blur-xs"
        />
      )}

      {/* UNIFIED COLLAPSIBLE LEFT SIDEBAR */}
      <aside
        style={{
          backgroundColor: contactsSidebarOv?.bgColor || sidebarBg,
          color: contactsSidebarOv?.textColor || sidebarText,
          ...(contactsSidebarOv?.borderColor ? { borderColor: contactsSidebarOv.borderColor } : {}),
        }}
        className={`fixed md:static inset-y-0 left-0 z-50 flex flex-col shrink-0 border-r ${sb.borderClass} shadow-xl md:shadow-none transition-all duration-200 ${
          isMobileSidebarOpen ? 'translate-x-0 w-72' : '-translate-x-full md:translate-x-0'
        } ${isDesktopSidebarCollapsed ? 'md:w-0 md:overflow-hidden md:border-r-0' : 'md:w-72'} ${
          isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
        }`}
      >
        <div
          onClick={() => {
            if (isEditMode) {
              selectElement({
                id: 'contacts.sidebar',
                label: 'Barra Lateral Contactos',
                defaultLabel: contactsModuleTitle,
              });
            }
          }}
          className={`px-4 py-3.5 border-b ${sb.borderClass} flex items-center justify-between gap-2 shrink-0 ${
            isEditMode ? 'cursor-pointer hover:bg-white/5' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <PamperoLogo
              customUrl={theme?.customLogoUrl || theme?.logoUrl}
              height={28}
              navBgColor={contactsSidebarOv?.bgColor || sidebarBg}
              onDarkBackground={isSidebarDark}
            />
            <div className="min-w-0">
              <span
                style={{ color: sidebarAccent }}
                className="font-display font-bold text-[13px] uppercase tracking-wider block leading-tight truncate"
              >
                {contactsSidebarOv?.label || contactsModuleTitle}
              </span>
              <span className="text-[10px] opacity-75 block truncate">
                {contactsSidebarOv?.subtitle || contactsModuleSubtitle}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsDesktopSidebarCollapsed(true)}
            className="hidden md:flex p-1.5 rounded-xs hover:bg-white/10 opacity-75 hover:opacity-100 cursor-pointer transition-colors"
            title="Ocultar barra lateral"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setIsMobileSidebarOpen(false)}
            className="md:hidden p-1.5 rounded-xs hover:bg-white/10 cursor-pointer"
            title="Cerrar menú"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Botón rápido global para crear tarea sin salir de Contactos */}
        <QuickTaskSidebarButton variant="sidebar" moduleLabel="Contactos" />

        {/* Sidebar Navigation by Contact Category */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          <div className="space-y-1">
            <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
              Directorio por Tipo
            </p>

            {categoryNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = categoryFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setCategoryFilter(item.id);
                    setIsMobileSidebarOpen(false);
                  }}
                  style={
                    isActive
                      ? {
                          backgroundColor: sidebarActiveBg,
                          color: sidebarActiveText,
                        }
                      : undefined
                  }
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xs text-xs font-bold transition-colors cursor-pointer text-left ${
                    isActive
                      ? 'shadow-2xs'
                      : 'opacity-80 hover:opacity-100 hover:bg-white/10'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className="w-4 h-4 shrink-0"
                      style={isActive ? { color: sidebarActiveText } : undefined}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    <span className="px-1.5 py-0.5 rounded-xs bg-white/10 text-[10px] font-mono tabular-nums">
                      {item.count}
                    </span>
                    {isActive && (
                      <span
                        style={{ backgroundColor: sidebarAccent }}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                      />
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1 pt-3 border-t border-white/10">
            <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
              Alta Rápida
            </p>
            <button
              type="button"
              onClick={() => {
                setIsMobileSidebarOpen(false);
                openNewModal('cuenta_importante');
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-90 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Plus className="w-4 h-4 shrink-0" style={{ color: sidebarAccent }} />
              <span className="truncate">Nueva Cuenta / Organismo</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsMobileSidebarOpen(false);
                openNewModal('proveedor');
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-85 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Truck className="w-4 h-4 shrink-0 text-amber-300" />
              <span className="truncate">Nuevo Proveedor</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsMobileSidebarOpen(false);
                openNewModal('cliente');
              }}
              className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-85 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
            >
              <Building2 className="w-4 h-4 shrink-0 text-sky-300" />
              <span className="truncate">Nuevo Cliente / Empresa</span>
            </button>
          </div>

          {(canOpenDashboard || canOpenCostsModule) && (
            <div className="space-y-1 pt-3 border-t border-white/10">
              <p className="px-2.5 text-[10px] font-black uppercase tracking-[0.18em] opacity-55 mb-1.5">
                Accesos Directos
              </p>
              {canOpenDashboard && onOpenDashboards && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenDashboards('resumen');
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-85 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
                >
                  <BarChart3 className="w-4 h-4 shrink-0" style={{ color: sidebarAccent }} />
                  <span className="truncate">Centro de Tableros</span>
                </button>
              )}
              {canOpenCostsModule && onOpenCosts && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSidebarOpen(false);
                    onOpenCosts();
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xs text-xs font-bold opacity-85 hover:opacity-100 hover:bg-white/10 transition-colors cursor-pointer text-left"
                >
                  <Wallet className="w-4 h-4 shrink-0 text-emerald-400" />
                  <span className="truncate">Costos & Finanzas</span>
                </button>
              )}
            </div>
          )}
        </nav>

        {/* Sidebar Footer */}
        <div className={`p-3 border-t ${sb.borderClass} space-y-2 shrink-0`}>
          <div className={`px-2 py-1.5 rounded-xs ${sb.subtleBgClass} border ${sb.borderClass}`}>
            <span className="text-[9px] uppercase tracking-widest opacity-60 block">
              Colaborador Activo
            </span>
            <span className="text-xs font-bold block truncate">{operatorName}</span>
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{ backgroundColor: sidebarActiveBg, color: sb.activeButtonText }}
            className="w-full py-2 px-3 hover:opacity-90 rounded-xs text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-opacity cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{st?.contactsBackBtnText || 'Volver al Hub'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN WORKSPACE CONTENT AREA */}
      <div className="flex-1 flex flex-col h-full min-w-0">
        {/* Crisp White Workspace Bar */}
        <header
          style={{
            backgroundColor: contactsHeaderOv?.bgColor || headerBg,
            color: contactsHeaderOv?.textColor || headerText,
            borderColor: contactsHeaderOv?.borderColor || cardBorder,
          }}
          onClick={(e) => {
            if (isEditMode && e.target === e.currentTarget) {
              selectElement({
                id: 'contacts.header',
                label: 'Barra Superior Contactos',
                defaultLabel: activeCategoryMeta.label,
              });
            }
          }}
          className={`border-b px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0 shadow-2xs z-10 ${
            isEditMode ? 'ring-1 ring-[#FDB813]/60' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              style={{ color: contactsHeaderOv?.textColor || headerText }}
              className="md:hidden p-2 hover:bg-black/5 rounded-xs cursor-pointer"
              title="Abrir menú lateral"
            >
              <Menu className="w-5 h-5" />
            </button>

            {isDesktopSidebarCollapsed && (
              <div className="hidden md:inline-flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsDesktopSidebarCollapsed(false)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] text-[#18231C] rounded-xs text-xs font-bold cursor-pointer transition-colors"
                  title="Mostrar barra lateral"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                  <span>Menú</span>
                </button>
                <QuickTaskSidebarButton variant="icon" moduleLabel="Contactos" />
              </div>
            )}

            <div className="min-w-0">
              <div
                style={{ color: headerSub }}
                className="flex items-center gap-1.5 text-[11px] uppercase font-bold tracking-wider"
              >
                <span>{contactsSidebarOv?.label || st?.contactsTitle || st?.crmContactsTitle || 'Directorio de Contactos'}</span>
                <ChevronRight className="w-3 h-3 opacity-60" />
                <span>{st?.contactsSubtitle || st?.crmContactsSubtitle || 'Sincronizado en vivo'}</span>
              </div>
              <h1
                style={{ color: contactsHeaderOv?.textColor || headerText }}
                className="font-display font-bold text-lg sm:text-xl uppercase tracking-wider flex items-center gap-2 mt-0.5 leading-none truncate"
              >
                <ActiveIcon className="w-5 h-5 shrink-0 text-[#0F766E]" />
                <span className="truncate">{activeCategoryMeta.label}</span>
              </h1>
            </div>
          </div>

          <InternalHeaderActions
            moduleLabel="Contactos"
            onBackToHub={onClose}
            backLabel={st?.contactsBackBtnText || 'Volver al Hub'}
            onOpenDashboards={
              canOpenDashboard && onOpenDashboards ? () => onOpenDashboards('resumen') : undefined
            }
            extraMenuItems={
              canOpenCostsModule && onOpenCosts
                ? [
                    {
                      label: 'Costos & Finanzas',
                      onClick: onOpenCosts,
                      icon: <Wallet className="w-3.5 h-3.5 text-emerald-700" />,
                    },
                  ]
                : []
            }
            rightSlot={
              <>
                <CustomActionButtonsBar
                  buttons={theme?.contactsCustomButtons}
                  fallbackWhatsapp={theme?.whatsappNumber}
                  compact
                />
                <button
                  type="button"
                  onClick={() =>
                    openNewModal(categoryFilter === 'todos' ? 'cuenta_importante' : categoryFilter)
                  }
                  style={{ backgroundColor: btnBg, color: btnText }}
                  className="px-3 py-1.5 hover:brightness-105 rounded-xs text-[11px] font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{st?.contactsNewBtnText || 'Nuevo Contacto'}</span>
                </button>
              </>
            }
          />
        </header>

        {/* Scrollable Content Viewport */}
        <div className="flex-1 overflow-y-scroll min-w-0">
          <div className="w-full max-w-[1600px] mx-auto p-4 sm:p-6 space-y-4">
            {/* Search & Branch Filter */}
            <div
              style={{ backgroundColor: cardBg, borderColor: cardBorder }}
              className="border rounded-xs p-3 flex flex-wrap items-center gap-3"
            >
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-[#8C827A] absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    st?.contactsSearchPlaceholder ||
                    'Buscar por nombre, proveedor, organismo, ARCA, ATM, CUIT, mail o teléfono...'
                  }
                  className="w-full pl-9 pr-3 py-2 text-xs border border-[#DCD4C9] rounded-xs outline-none focus:border-[#18231C]"
                />
              </div>

              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                className="px-3 py-2 text-xs border border-[#DCD4C9] rounded-xs bg-white font-semibold text-[#18231C] outline-none cursor-pointer"
              >
                <option value="todos">Local: Todos</option>
                {configuredBranchNames.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>

              <span className="text-[11px] font-bold uppercase text-[#6F6860] tabular-nums ml-auto">
                {filteredList.length} contactos
              </span>
            </div>

            {/* Contacts Table */}
            <div
              style={{ backgroundColor: cardBg, borderColor: cardBorder }}
              className="border rounded-xs overflow-hidden shadow-2xs"
            >
              {filteredList.length === 0 ? (
                <div className="p-10 text-center space-y-2 text-[#6F6860]">
                  <p className="text-sm font-semibold text-[#18231C]">
                    No se encontraron contactos con este filtro.
                  </p>
                  <p className="text-xs">
                    Podés agregar proveedores, clientes o cuentas de ARCA, ATM y bancos desde "Nuevo Contacto".
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#FAF8F5] border-b border-[#DCD4C9] text-[10px] uppercase tracking-wider text-[#6F6860]">
                      <tr>
                        <th className="p-3 font-bold">Nombre / Organismo</th>
                        <th className="p-3 font-bold">Categoría</th>
                        <th className="p-3 font-bold">Teléfono / WhatsApp</th>
                        <th className="p-3 font-bold">Email</th>
                        <th className="p-3 font-bold">CUIT / DNI</th>
                        <th className="p-3 font-bold">Local</th>
                        <th className="p-3 font-bold text-right">Acciones</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#ECE5DC]">
                      {filteredList.map((row) => {
                        const meta = CATEGORY_META[row.category];
                        const cleanPhone = (row.whatsapp || row.phone || '').replace(/\D/g, '');
                        return (
                          <tr key={row.uid} className="hover:bg-[#FAF8F5]/80 transition-colors">
                            <td className="p-3">
                              <div className="font-bold text-[#18231C]">{row.name}</div>
                              {row.companyOrOrg && row.companyOrOrg !== row.name && (
                                <div className="text-[11px] text-[#6F6860]">{row.companyOrOrg}</div>
                              )}
                              {row.address && (
                                <div className="text-[10px] text-[#8C827A] flex items-center gap-1 mt-0.5">
                                  <MapPin className="w-2.5 h-2.5 shrink-0" />
                                  <span>{row.address}</span>
                                </div>
                              )}
                              {row.notes && (
                                <div className="text-[10px] text-[#4A453F] mt-0.5 italic">{row.notes}</div>
                              )}
                              {isCompanyContact(row) && row.logoSpec && (
                                <div className="mt-1.5 inline-flex items-center flex-wrap gap-1.5 px-2 py-0.5 bg-purple-50 border border-purple-200 rounded-xs text-[10px] text-purple-950 font-semibold">
                                  <Palette className="w-3 h-3 text-purple-700 shrink-0" />
                                  <span>
                                    Logo: {row.logoSpec.technique || 'Especificación cargada'}
                                    {row.logoSpec.dimensions ? ` · ${row.logoSpec.dimensions}` : ''}
                                    {row.logoSpec.colors ? ` · ${row.logoSpec.colors}` : ''}
                                  </span>
                                  {row.logoSpec.pdfUrl && (
                                    <a
                                      href={row.logoSpec.pdfUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      download={row.logoSpec.pdfName || `Logo_${row.name}.pdf`}
                                      className="underline font-bold text-purple-800 hover:text-purple-950"
                                    >
                                      PDF
                                    </a>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="p-3">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-xs border text-[10px] font-bold ${meta.badgeClass}`}
                              >
                                {meta.label}
                              </span>
                              {row.subCategory && (
                                <span className="block text-[10px] text-[#6F6860] mt-1 font-medium">
                                  {row.subCategory}
                                </span>
                              )}
                            </td>
                            <td className="p-3 font-mono tabular-nums">
                              {row.phone || row.whatsapp ? (
                                <div className="flex items-center gap-1.5">
                                  <Phone className="w-3 h-3 text-[#6F6860] shrink-0" />
                                  <span>{row.whatsapp || row.phone}</span>
                                  {cleanPhone.length >= 7 && (
                                    <a
                                      href={`https://wa.me/${cleanPhone}`}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="px-1.5 py-0.5 bg-[#25D366]/15 hover:bg-[#25D366]/25 text-emerald-800 rounded-xs text-[10px] font-sans font-bold inline-flex items-center gap-0.5"
                                      title="Abrir WhatsApp"
                                    >
                                      <MessageCircle className="w-2.5 h-2.5" />
                                      <span>WA</span>
                                    </a>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[#A69E94]">-</span>
                              )}
                            </td>
                            <td className="p-3">
                              {row.email ? (
                                <div className="flex items-center gap-1.5">
                                  <Mail className="w-3 h-3 text-[#6F6860] shrink-0" />
                                  <span className="truncate max-w-[180px]">{row.email}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyValue(`em-${row.uid}`, row.email)}
                                    className="p-1 hover:bg-[#ECE5DC] rounded-xs text-[#6F6860] cursor-pointer"
                                    title="Copiar email"
                                  >
                                    {copiedId === `em-${row.uid}` ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#A69E94]">-</span>
                              )}
                            </td>
                            <td className="p-3 font-mono tabular-nums">
                              {row.cuitOrDni ? (
                                <div className="flex items-center gap-1">
                                  <span>{row.cuitOrDni}</span>
                                  <button
                                    type="button"
                                    onClick={() => copyValue(`id-${row.uid}`, row.cuitOrDni)}
                                    className="p-1 hover:bg-[#ECE5DC] rounded-xs text-[#6F6860] cursor-pointer"
                                    title="Copiar CUIT/DNI"
                                  >
                                    {copiedId === `id-${row.uid}` ? (
                                      <Check className="w-3 h-3 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3 h-3" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[#A69E94]">-</span>
                              )}
                            </td>
                            <td className="p-3 text-[11px] font-medium text-[#4A453F]">
                              {row.branch || 'General'}
                            </td>
                            <td className="p-3 text-right">
                              <div className="inline-flex items-center gap-1 flex-wrap justify-end">
                                {isCompanyContact(row) && (
                                  <button
                                    type="button"
                                    onClick={() => openLogoSpecModal(row)}
                                    className={`px-2 py-1 border rounded-xs text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors ${
                                      row.logoSpec
                                        ? 'bg-purple-50 hover:bg-purple-100 border-purple-300 text-purple-950'
                                        : 'bg-[#FAF8F5] hover:bg-purple-50 border-[#DCD4C9] text-[#18231C]'
                                    }`}
                                    title={
                                      row.logoSpec
                                        ? 'Ver / editar Ficha Técnica de Logo de esta empresa'
                                        : 'Cargar Ficha Técnica de Logo y PDF de esta empresa'
                                    }
                                  >
                                    <Palette className="w-3 h-3 text-purple-700" />
                                    <span>{row.logoSpec ? 'Ficha Logo ✓' : 'Ficha Logo'}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditOrPromoteModal(row)}
                                  className="px-2 py-1 bg-[#FAF8F5] hover:bg-[#ECE5DC] border border-[#DCD4C9] rounded-xs text-[11px] font-bold text-[#18231C] flex items-center gap-1 cursor-pointer"
                                  title={
                                    row.editableRecord
                                      ? 'Editar contacto'
                                      : 'Guardar / completar ficha en agenda'
                                  }
                                >
                                  <Edit3 className="w-3 h-3" />
                                  <span>{row.editableRecord ? 'Editar' : 'Completar'}</span>
                                </button>
                                {row.editableRecord && (
                                  confirmDeleteId === row.editableRecord.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => handleDelete(row.editableRecord!)}
                                        className="px-2 py-1 bg-rose-600 text-white text-[10px] font-bold uppercase rounded-xs cursor-pointer"
                                      >
                                        Sí
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="px-2 py-1 bg-white border border-[#DCD4C9] text-[10px] font-bold rounded-xs cursor-pointer"
                                      >
                                        No
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(row.editableRecord!.id)}
                                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-xs cursor-pointer"
                                      title="Eliminar contacto"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Modal Crear / Editar Contacto */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[92vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <h3 className="font-bold text-sm uppercase tracking-wider flex items-center gap-2">
                <User className="w-4 h-4 text-[#FDB813]" />
                <span>{editingRecord ? 'Editar Contacto' : 'Guardar Contacto en Agenda'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-3.5 overflow-y-auto text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Categoría *
                  </label>
                  <select
                    value={formCategory}
                    onChange={(e) => {
                      const cat = e.target.value as ContactCategory;
                      setFormCategory(cat);
                      if (cat === 'cuenta_importante' && !formSubCategory) {
                        setFormSubCategory('ARCA (AFIP)');
                      }
                    }}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white font-bold outline-none"
                  >
                    <option value="cuenta_importante">Cuenta Importante (Estado, ARCA, ATM...)</option>
                    <option value="proveedor">Proveedor</option>
                    <option value="cliente">Cliente / Empresa</option>
                    <option value="colaborador">Colaborador</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Subcategoría / Tipo
                  </label>
                  <input
                    type="text"
                    list="contact-subcategories"
                    value={formSubCategory}
                    onChange={(e) => setFormSubCategory(e.target.value)}
                    placeholder="Ej: ARCA, ATM, Proveedor del Estado..."
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none"
                  />
                  <datalist id="contact-subcategories">
                    {IMPORTANT_SUBCATEGORIES.map((s) => (
                      <option key={s} value={s} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Nombre / Titular *
                  </label>
                  <input
                    type="text"
                    required
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    placeholder="Ej: ARCA Agencia Mendoza / Juan Pérez"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-semibold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Empresa / Organismo
                  </label>
                  <input
                    type="text"
                    value={formCompanyOrOrg}
                    onChange={(e) => setFormCompanyOrOrg(e.target.value)}
                    placeholder="Razón social o entidad"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Teléfono
                  </label>
                  <input
                    type="text"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="261..."
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-mono outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    WhatsApp
                  </label>
                  <input
                    type="text"
                    value={formWhatsapp}
                    onChange={(e) => setFormWhatsapp(e.target.value)}
                    placeholder="549261..."
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-mono outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    placeholder="contacto@organismo.gob.ar"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    CUIT / DNI / N° Cuenta
                  </label>
                  <input
                    type="text"
                    value={formCuitOrDni}
                    onChange={(e) => setFormCuitOrDni(e.target.value)}
                    placeholder="30-XXXXXXXX-X"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-mono outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Local Vinculado
                  </label>
                  <select
                    value={formBranch}
                    onChange={(e) => setFormBranch(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white outline-none"
                  >
                    <option value="Todas">Todas las sucursales</option>
                    {configuredBranchNames.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Dirección
                  </label>
                  <input
                    type="text"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    placeholder="Domicilio o sede"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Notas / Datos Clave (CBU, Alias, Usuario Portal, Horarios)
                </label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Referencias útiles, n° de cliente, internos..."
                  className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none resize-none"
                />
              </div>

              <div className="pt-3 border-t border-[#DCD4C9] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-3.5 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="px-5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold uppercase rounded-xs cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Guardando...' : 'Guardar Contacto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Ficha Técnica de Logo (Exclusivo para Empresas) */}
      {logoModalEntry && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xs border border-[#DCD4C9] shadow-2xl max-w-xl w-full overflow-hidden flex flex-col max-h-[92vh]">
            <div className="bg-[#18231C] px-5 py-4 flex items-center justify-between text-white">
              <div className="min-w-0">
                <span className="text-[10px] font-black uppercase tracking-widest text-[#FDB813] block">
                  Ficha Técnica de Logo — Empresa
                </span>
                <h3 className="font-bold text-sm uppercase tracking-wider truncate mt-0.5 flex items-center gap-2">
                  <Palette className="w-4 h-4 text-[#FDB813] shrink-0" />
                  <span className="truncate">{logoModalEntry.companyOrOrg || logoModalEntry.name}</span>
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLogoModalEntry(null)}
                className="text-white/70 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveLogoSpec} className="p-5 space-y-3.5 overflow-y-auto text-xs">
              <div className="p-2.5 bg-purple-50/70 border border-purple-200 rounded-xs text-[11px] text-purple-950">
                Esta ficha queda sincronizada con el <strong>Cotizador</strong>: cuando coticen para esta empresa, los vendedores verán al instante las especificaciones y el PDF del logo.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Técnica / Aplicación
                  </label>
                  <select
                    value={logoTechnique}
                    onChange={(e) => setLogoTechnique(e.target.value)}
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs bg-white font-bold outline-none"
                  >
                    <option value="Bordado">Bordado</option>
                    <option value="DTF">DTF</option>
                    <option value="Serigrafía">Serigrafía</option>
                    <option value="Sublimado">Sublimado</option>
                    <option value="Vinilo Termotransferible">Vinilo Termotransferible</option>
                    <option value="Transfer">Transfer</option>
                    <option value="Aplique / Parche">Aplique / Parche</option>
                    <option value="Mixto (Bordado + Estampado)">Mixto (Bordado + Estampado)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Material
                  </label>
                  <input
                    type="text"
                    value={logoMaterial}
                    onChange={(e) => setLogoMaterial(e.target.value)}
                    placeholder="Ej: Hilo poliéster alta resistencia / Film DTF"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Tamaño / Medidas
                  </label>
                  <input
                    type="text"
                    value={logoDimensions}
                    onChange={(e) => setLogoDimensions(e.target.value)}
                    placeholder="Ej: 8x4 cm pecho / 25x12 cm espalda"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Ubicación en Prenda
                  </label>
                  <input
                    type="text"
                    value={logoPlacement}
                    onChange={(e) => setLogoPlacement(e.target.value)}
                    placeholder="Ej: Bolsillo izquierdo + Espalda alta"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Colores / Pantone / Hilos
                </label>
                <input
                  type="text"
                  value={logoColors}
                  onChange={(e) => setLogoColors(e.target.value)}
                  placeholder="Ej: Negro, Amarillo Pantone 116C, Blanco (sin fondo)"
                  className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Código de Matriz / Ponchado
                  </label>
                  <input
                    type="text"
                    value={logoMatrixCode}
                    onChange={(e) => setLogoMatrixCode(e.target.value)}
                    placeholder="Ej: MAT-2026-045 / 6.500 puntadas"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-mono outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                    Costo Unitario Ref. ($)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={logoEstimatedCost}
                    onChange={(e) => setLogoEstimatedCost(e.target.value)}
                    placeholder="Ej: 2500"
                    className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs font-mono outline-none"
                  />
                </div>
              </div>

              {/* PDF del Logo */}
              <div className="pt-2 border-t border-[#ECE5DC] space-y-2">
                <label className="block text-[10px] font-black uppercase text-[#18231C] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-purple-700" />
                  <span>Archivo PDF del Logo (Arte / Vector / Ficha)</span>
                </label>

                {logoPdfUrl ? (
                  <div className="p-2.5 bg-purple-50 border border-purple-200 rounded-xs flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-purple-950 truncate">
                      {logoPdfName || 'Logo_Empresa.pdf'}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={logoPdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        download={logoPdfName || 'Logo_Empresa.pdf'}
                        className="px-2.5 py-1 bg-white hover:bg-purple-100 border border-purple-300 rounded-xs text-[11px] font-bold text-purple-950 inline-flex items-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>Ver / Descargar</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          setLogoPdfUrl(undefined);
                          setLogoPdfName(undefined);
                        }}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded-xs cursor-pointer"
                        title="Quitar PDF"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ) : (
                  <label className="w-full py-2.5 px-3 bg-[#FAF8F5] hover:bg-purple-50 border-2 border-dashed border-[#DCD4C9] hover:border-purple-400 rounded-xs text-xs font-bold text-[#18231C] uppercase flex items-center justify-center gap-2 cursor-pointer transition-colors">
                    <Upload className="w-4 h-4 text-purple-700" />
                    <span>Subir PDF del Logo (máx. 10MB)</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="hidden"
                      onChange={handleLogoPdfChange}
                    />
                  </label>
                )}
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-[#6F6860] mb-1">
                  Observaciones Técnicas (Taller / Bordador)
                </label>
                <textarea
                  rows={2}
                  value={logoNotes}
                  onChange={(e) => setLogoNotes(e.target.value)}
                  placeholder="Ej: En camperas oscuras usar hilo blanco en el texto, en chombas claras usar azul marino..."
                  className="w-full px-2.5 py-2 border border-[#DCD4C9] rounded-xs outline-none resize-none"
                />
              </div>

              {logoError && (
                <div className="p-2.5 bg-rose-50 border border-rose-300 text-rose-900 rounded-xs text-[11px] font-bold">
                  {logoError}
                </div>
              )}

              <div className="pt-3 border-t border-[#DCD4C9] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setLogoModalEntry(null)}
                  className="px-3.5 py-2 text-xs font-bold text-[#6F6860] hover:text-[#18231C] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSavingLogo}
                  className="px-5 py-2 bg-[#18231C] hover:bg-black text-[#FDB813] text-xs font-bold uppercase rounded-xs cursor-pointer disabled:opacity-50"
                >
                  {isSavingLogo ? 'Guardando...' : 'Guardar Ficha de Logo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
