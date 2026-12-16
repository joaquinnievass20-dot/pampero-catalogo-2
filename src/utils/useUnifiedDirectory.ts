import { useEffect, useMemo, useState } from 'react';
import {
  CompanyLogoSpec,
  ContactCategory,
  CRMContactRecord,
  CRMOrder,
  EmployeeAccount,
  LeadVisit,
  PricingSupplier,
  RegisteredUser,
  SupplierOrder,
} from '../types';
import {
  subscribeToCRMContacts,
  subscribeToCRMOrders,
  subscribeToFirestoreEmployees,
  subscribeToFirestoreUsers,
  subscribeToLeadVisits,
  subscribeToSupplierOrders,
} from '../services/firebase';
import { subscribeToPriceSuppliers } from '../services/pricingFirebase';
import { useConfiguredBranches } from './useConfiguredBranches';
import { fixUtf8Encoding } from './encodingUtils';
import { normalizeCompanyKey } from './companyDirectorySync';

export interface UnifiedDirectoryEntry {
  uid: string;
  source: 'custom' | 'colaborador' | 'cliente' | 'proveedor' | 'proveedor_precios';
  editableRecord?: CRMContactRecord;
  category: ContactCategory;
  subCategory?: string;
  name: string;
  companyOrOrg?: string;
  phone?: string;
  whatsapp?: string;
  email?: string;
  cuitOrDni?: string;
  branch?: string;
  address?: string;
  notes?: string;
  logoSpec?: CompanyLogoSpec;
}

/**
 * Directorio unificado en tiempo real que sincroniza Contactos, Proveedores de Precios,
 * Pedidos a Proveedor, Colaboradores, Clientes Registrados, Pedidos CRM y Visitas.
 */
export function useUnifiedDirectory() {
  const { branchNames: configuredBranchNames, resolveBranch: resolveConfiguredBranch } = useConfiguredBranches();

  const [customContacts, setCustomContacts] = useState<CRMContactRecord[]>([]);
  const [employees, setEmployees] = useState<EmployeeAccount[]>([]);
  const [users, setUsers] = useState<RegisteredUser[]>([]);
  const [crmOrders, setCrmOrders] = useState<CRMOrder[]>([]);
  const [leadVisits, setLeadVisits] = useState<LeadVisit[]>([]);
  const [supplierOrders, setSupplierOrders] = useState<SupplierOrder[]>([]);
  const [priceSuppliers, setPriceSuppliers] = useState<PricingSupplier[]>([]);

  useEffect(() => {
    const u1 = subscribeToCRMContacts(setCustomContacts);
    const u2 = subscribeToFirestoreEmployees(setEmployees);
    const u3 = subscribeToFirestoreUsers(setUsers);
    const u4 = subscribeToCRMOrders(setCrmOrders);
    const u5 = subscribeToLeadVisits(setLeadVisits);
    const u6 = subscribeToSupplierOrders(setSupplierOrders);
    const u7 = subscribeToPriceSuppliers(setPriceSuppliers);
    return () => {
      u1();
      u2();
      u3();
      u4();
      u5();
      u6();
      u7();
    };
  }, []);

  const entries = useMemo<UnifiedDirectoryEntry[]>(() => {
    const rows: UnifiedDirectoryEntry[] = [];
    const seenKeys = new Set<string>();

    // 1. Contactos guardados en Directorio (máxima prioridad editable)
    customContacts.forEach((c) => {
      const normName = fixUtf8Encoding(c.name || '').toLowerCase().trim();
      const normCompanyKey = normalizeCompanyKey(c.companyOrOrg || c.name);
      const normNameKey = normalizeCompanyKey(c.name);
      const kEmail = `${c.category}:${(c.email || c.name || '').toLowerCase().trim()}`;
      const kName = `${c.category}:name:${normName}`;
      seenKeys.add(kEmail);
      if (normName) seenKeys.add(kName);
      if (normCompanyKey) seenKeys.add(`${c.category}:canon:${normCompanyKey}`);
      if (normNameKey) seenKeys.add(`${c.category}:canon:${normNameKey}`);
      rows.push({
        uid: `custom-${c.id}`,
        source: 'custom',
        editableRecord: c,
        category: c.category,
        subCategory: c.subCategory ? fixUtf8Encoding(c.subCategory) : undefined,
        name: fixUtf8Encoding(c.name),
        companyOrOrg: c.companyOrOrg ? fixUtf8Encoding(c.companyOrOrg) : undefined,
        phone: c.phone,
        whatsapp: c.whatsapp,
        email: c.email,
        cuitOrDni: c.cuitOrDni,
        branch: c.branch ? resolveConfiguredBranch(c.branch, true) : undefined,
        address: c.address ? fixUtf8Encoding(c.address) : undefined,
        notes: c.notes ? fixUtf8Encoding(c.notes) : undefined,
        logoSpec: c.logoSpec,
      });
    });

    // 2. Colaboradores activos (excluye cuentas genéricas de PC si ya están etiquetadas como sucursal, o las etiqueta claramente)
    employees.forEach((emp) => {
      if (emp.active === false) return;
      const email = String(emp.email || '').trim();
      const name = fixUtf8Encoding(emp.name || emp.sellerName || email.split('@')[0] || 'Colaborador');
      const k = `colaborador:${(email || name).toLowerCase()}`;
      const kName = `colaborador:name:${name.toLowerCase()}`;
      if (seenKeys.has(k) || seenKeys.has(kName)) return;
      seenKeys.add(k);
      seenKeys.add(kName);
      rows.push({
        uid: `emp-${emp.id}`,
        source: 'colaborador',
        category: 'colaborador',
        subCategory: emp.isBranchAccount
          ? 'Cuenta PC Sucursal'
          : emp.sellerRole === 'encargado'
            ? 'Encargado General'
            : 'Colaborador Local',
        name,
        companyOrOrg: emp.branch ? resolveConfiguredBranch(emp.branch, true) : 'Pampero Gran Mendoza',
        phone: emp.phone,
        whatsapp: emp.phone,
        email,
        cuitOrDni: undefined,
        branch: emp.branch ? resolveConfiguredBranch(emp.branch, true) : 'Todas',
      });
    });

    // 3. Clientes registrados
    users
      .filter((u) => u.role === 'client' || (!u.role && u.type !== 'admin' && u.type !== 'empleado'))
      .forEach((u) => {
        const displayName = fixUtf8Encoding(u.clientData?.companyName || u.clientData?.fullName || u.name || u.email);
        const canonKey = normalizeCompanyKey(u.clientData?.companyName || displayName);
        const k = `cliente:${(u.email || displayName).toLowerCase().trim()}`;
        const kName = `cliente:name:${displayName.toLowerCase().trim()}`;
        const kCanon = canonKey ? `cliente:canon:${canonKey}` : '';
        if (seenKeys.has(k) || seenKeys.has(kName) || (kCanon && seenKeys.has(kCanon))) return;
        seenKeys.add(k);
        seenKeys.add(kName);
        if (kCanon) seenKeys.add(kCanon);
        rows.push({
          uid: `usr-${u.id}`,
          source: 'cliente',
          category: 'cliente',
          subCategory: u.clientType === 'empresa' ? 'Empresa' : 'Consumidor Final',
          name: displayName,
          companyOrOrg: u.clientData?.companyName ? fixUtf8Encoding(u.clientData.companyName) : undefined,
          phone: u.phone || u.clientData?.phone,
          whatsapp: u.phone || u.clientData?.phone,
          email: u.email,
          cuitOrDni: u.clientData?.cuit,
          address: u.clientData?.address ? fixUtf8Encoding(u.clientData.address) : undefined,
          branch: u.nearestBranch ? resolveConfiguredBranch(u.nearestBranch, true) : undefined,
        });
      });

    // 4. Empresas / Clientes de Pedidos CRM
    crmOrders.forEach((o) => {
      const nm = fixUtf8Encoding(o.clientName || '').trim();
      if (!nm) return;
      const canonKey = normalizeCompanyKey(nm);
      const k = `cliente:${(o.clientEmail || nm).toLowerCase()}`;
      const kName = `cliente:name:${nm.toLowerCase()}`;
      const kCanon = canonKey ? `cliente:canon:${canonKey}` : '';
      if (seenKeys.has(k) || seenKeys.has(kName) || (kCanon && seenKeys.has(kCanon))) return;
      seenKeys.add(k);
      seenKeys.add(kName);
      if (kCanon) seenKeys.add(kCanon);
      rows.push({
        uid: `ord-${o.id}`,
        source: 'cliente',
        category: 'cliente',
        subCategory: o.clientType === 'empresa' ? 'Empresa Gestión' : 'Cliente Gestión',
        name: nm,
        companyOrOrg: o.clientType === 'empresa' ? nm : undefined,
        phone: o.clientPhone,
        whatsapp: o.clientPhone,
        email: o.clientEmail,
        address: o.companyLocation ? fixUtf8Encoding(o.companyLocation) : undefined,
        branch: o.branch ? resolveConfiguredBranch(o.branch, true) : undefined,
      });
    });

    // 5. Prospectos / Empresas de Visitas CRM
    leadVisits.forEach((v) => {
      const nm = fixUtf8Encoding(v.companyName || '').trim();
      if (!nm) return;
      const canonKey = normalizeCompanyKey(nm);
      const k = `cliente:${(v.email || nm).toLowerCase()}`;
      const kName = `cliente:name:${nm.toLowerCase()}`;
      const kCanon = canonKey ? `cliente:canon:${canonKey}` : '';
      if (seenKeys.has(k) || seenKeys.has(kName) || (kCanon && seenKeys.has(kCanon))) return;
      seenKeys.add(k);
      seenKeys.add(kName);
      if (kCanon) seenKeys.add(kCanon);
      rows.push({
        uid: `vis-${v.id}`,
        source: 'cliente',
        category: 'cliente',
        subCategory: v.contactName ? `Contacto: ${fixUtf8Encoding(v.contactName)}` : 'Prospecto Visita',
        name: v.contactName ? `${nm} (${fixUtf8Encoding(v.contactName)})` : nm,
        companyOrOrg: nm,
        phone: v.phone,
        whatsapp: v.phone,
        email: v.email,
        address: v.companyLocation ? fixUtf8Encoding(v.companyLocation) : undefined,
        branch: v.branch ? resolveConfiguredBranch(v.branch, true) : undefined,
      });
    });

    // 6. Proveedores del módulo Precios (sincronizados automáticamente con Contactos y Facturas de Costos)
    priceSuppliers.forEach((ps) => {
      const sp = fixUtf8Encoding(ps.name || '').trim();
      if (!sp) return;
      const k = `proveedor:${sp.toLowerCase()}`;
      const kName = `proveedor:name:${sp.toLowerCase()}`;
      if (seenKeys.has(k) || seenKeys.has(kName)) return;
      seenKeys.add(k);
      seenKeys.add(kName);
      rows.push({
        uid: `psup-${ps.id}`,
        source: 'proveedor_precios',
        category: 'proveedor',
        subCategory: ps.sectors?.length ? `Proveedor Precios (${ps.sectors.slice(0, 2).join(', ')})` : 'Proveedor de Precios',
        name: sp,
        companyOrOrg: sp,
        cuitOrDni: ps.cuit || undefined,
        phone: ps.phone || undefined,
        whatsapp: ps.phone || undefined,
        email: ps.email || undefined,
        notes: ps.notes ? fixUtf8Encoding(ps.notes) : (ps.contactName ? `Contacto: ${fixUtf8Encoding(ps.contactName)}` : undefined),
      });
    });

    // 7. Proveedores desde Pedidos a Proveedor CRM
    supplierOrders.forEach((so) => {
      const sp = fixUtf8Encoding(so.supplierName || '').trim();
      if (!sp) return;
      const k = `proveedor:${sp.toLowerCase()}`;
      const kName = `proveedor:name:${sp.toLowerCase()}`;
      if (seenKeys.has(k) || seenKeys.has(kName)) return;
      seenKeys.add(k);
      seenKeys.add(kName);
      rows.push({
        uid: `sup-${sp.toLowerCase()}`,
        source: 'proveedor',
        category: 'proveedor',
        subCategory: 'Proveedor Textil / Indumentaria',
        name: sp,
        companyOrOrg: sp,
        branch: so.branchDestination ? resolveConfiguredBranch(so.branchDestination, true) : undefined,
        notes: so.responsibleStaff ? `Responsable interno: ${fixUtf8Encoding(so.responsibleStaff)}` : undefined,
      });
    });

    return rows.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
  }, [customContacts, employees, users, crmOrders, leadVisits, priceSuppliers, supplierOrders, resolveConfiguredBranch]);

  const suppliers = useMemo(() => entries.filter((e) => e.category === 'proveedor'), [entries]);
  const clients = useMemo(() => entries.filter((e) => e.category === 'cliente'), [entries]);

  return {
    entries,
    suppliers,
    clients,
    customContacts,
    priceSuppliers,
    configuredBranchNames,
    resolveConfiguredBranch,
  };
}
