import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { useVisualEditor } from './VisualEditorContext';

export interface SidebarNavItemConfig {
  key: string;
  label: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  badge?: number;
  alertBadge?: number;
  active: boolean;
  onClick: () => void;
  buttonId?: string;
}

interface EditableSidebarNavGroupProps {
  /** Identificador único del grupo (ej. "crm.0", "sales.0", "pricing.main") */
  groupId: string;
  title?: string;
  items: SidebarNavItemConfig[];
  sidebarText?: string;
  sidebarMutedText?: string;
  sidebarAccent: string;
  sidebarActiveBg: string;
  sidebarActiveText?: string;
  compact?: boolean;
}

/**
 * Grupo de menú lateral directo y compacto (sin sub-desplegables anidados)
 * con soporte completo para Modo Edición Visual (renombrar, colores, ocultar y reordenar).
 */
export const EditableSidebarNavGroup: React.FC<EditableSidebarNavGroupProps> = ({
  groupId,
  title,
  items,
  sidebarText,
  sidebarMutedText,
  sidebarAccent,
  sidebarActiveBg,
  sidebarActiveText,
  compact = false,
}) => {
  const {
    isEditMode,
    selectedElement,
    selectElement,
    getElementOverride,
    getOrderedIds,
    moveBlock,
    reorderBlockByDrag,
  } = useVisualEditor();

  const [draggedZoneId, setDraggedZoneId] = useState<string | null>(null);

  const containerId = `nav.${groupId}`;
  const groupHeaderZoneId = `navgroup.${groupId}`;
  const groupHeaderOv = getElementOverride(groupHeaderZoneId);

  const defaultZoneIds = useMemo(
    () => items.map((item) => `nav.${groupId}.${item.key}`),
    [items, groupId]
  );

  const orderedZoneIds = getOrderedIds(containerId, defaultZoneIds);

  const itemMap = useMemo(() => {
    const m = new Map<string, SidebarNavItemConfig>();
    items.forEach((item) => m.set(`nav.${groupId}.${item.key}`, item));
    return m;
  }, [items, groupId]);

  const orderedItems = useMemo(() => {
    return orderedZoneIds
      .map((zoneId) => {
        const item = itemMap.get(zoneId);
        return item ? { zoneId, item } : null;
      })
      .filter((entry): entry is { zoneId: string; item: SidebarNavItemConfig } => Boolean(entry));
  }, [orderedZoneIds, itemMap]);

  if (groupHeaderOv?.hidden && !isEditMode) {
    return null;
  }

  const visibleItems = orderedItems.filter(({ zoneId }) => {
    const ov = getElementOverride(zoneId);
    return isEditMode || !ov?.hidden;
  });

  if (visibleItems.length === 0) {
    return null;
  }

  return (
    <div className={`space-y-1 ${groupHeaderOv?.hidden && isEditMode ? 'opacity-45 grayscale' : ''}`}>
      {title && (
        <div
          onClick={(e) => {
            if (isEditMode) {
              e.stopPropagation();
              selectElement({
                id: groupHeaderZoneId,
                label: `Sección ${title}`,
                defaultLabel: title,
              });
            }
          }}
          style={{
            color: groupHeaderOv?.textColor || sidebarMutedText,
          }}
          className={`px-2.5 text-[10px] font-black uppercase tracking-[0.16em] flex items-center justify-between gap-1 ${
            sidebarMutedText ? '' : 'opacity-55'
          } ${
            isEditMode
              ? 'cursor-pointer py-0.5 rounded-xs hover:bg-white/10 ring-1 ring-transparent hover:ring-[#FDB813]/60'
              : 'mb-0.5'
          }`}
        >
          <span className="truncate">{groupHeaderOv?.label?.trim() || title}</span>
          {isEditMode && groupHeaderOv?.hidden && (
            <span className="text-[8px] px-1 py-0.5 bg-amber-400 text-[#18231C] rounded-xs">
              OCULTA
            </span>
          )}
        </div>
      )}

      <div className="space-y-0.5">
        {visibleItems.map(({ zoneId, item }, index) => {
          const ov = getElementOverride(zoneId);
          const Icon = item.icon;
          const isSelected = item.active;
          const isEditSelected = isEditMode && selectedElement?.id === zoneId;

          const resolvedLabel = ov?.label?.trim() || item.label;
          const activeColor = ov?.accentColor || sidebarActiveText || sidebarAccent;
          const activeBg = ov?.bgColor || sidebarActiveBg;
          const idleTextColor = ov?.textColor || sidebarText;

          return (
            <div
              key={zoneId}
              draggable={isEditMode}
              onDragStart={() => isEditMode && setDraggedZoneId(zoneId)}
              onDragOver={(e) => {
                if (isEditMode) e.preventDefault();
              }}
              onDrop={(e) => {
                if (!isEditMode || !draggedZoneId) return;
                e.preventDefault();
                reorderBlockByDrag(containerId, defaultZoneIds, draggedZoneId, zoneId);
                setDraggedZoneId(null);
              }}
              onDragEnd={() => setDraggedZoneId(null)}
              className={ov?.hidden && isEditMode ? 'opacity-45 grayscale' : ''}
            >
              <div className="relative flex items-center gap-0.5">
                <button
                  id={item.buttonId}
                  type="button"
                  onClick={(e) => {
                    if (isEditMode) {
                      e.preventDefault();
                      e.stopPropagation();
                      selectElement({
                        id: zoneId,
                        label: `Menú ${item.label}`,
                        containerId,
                        defaultOrder: defaultZoneIds,
                        defaultLabel: item.label,
                      });
                      return;
                    }
                    item.onClick();
                  }}
                  style={
                    isSelected
                      ? {
                          backgroundColor: activeBg,
                          color: activeColor,
                          ...(ov?.borderColor ? { borderColor: ov.borderColor } : {}),
                        }
                      : {
                          ...(ov?.bgColor ? { backgroundColor: ov.bgColor } : {}),
                          ...(idleTextColor ? { color: idleTextColor } : {}),
                        }
                  }
                  className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-2.5 ${
                    compact ? 'py-1.5' : 'py-2'
                  } rounded-xs text-xs font-bold transition-all cursor-pointer group text-left ${
                    isSelected ? 'shadow-xs' : 'opacity-85 hover:opacity-100 hover:bg-white/10'
                  } ${
                    isEditSelected
                      ? 'ring-2 ring-[#FDB813]'
                      : isEditMode
                        ? 'ring-1 ring-white/15 hover:ring-[#FDB813]/70'
                        : ''
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    {isEditMode && (
                      <GripVertical className="w-3 h-3 text-[#FDB813] shrink-0 cursor-grab" />
                    )}
                    <Icon
                      style={{
                        color: isSelected
                          ? activeColor
                          : ov?.accentColor || sidebarMutedText || undefined,
                      }}
                      className="w-4 h-4 shrink-0 transition-colors"
                    />
                    <span className="truncate">{resolvedLabel}</span>
                  </span>

                  <span className="flex items-center gap-1.5 shrink-0">
                    {typeof item.alertBadge === 'number' && item.alertBadge > 0 && (
                      <span className="px-1.5 py-0.5 rounded-xs bg-rose-600 text-white text-[10px] font-mono font-black tabular-nums leading-none">
                        {item.alertBadge}
                      </span>
                    )}
                    {typeof item.badge === 'number' && item.badge > 0 && (
                      <span
                        style={
                          isSelected
                            ? { backgroundColor: sidebarAccent, color: '#18231C' }
                            : undefined
                        }
                        className={`px-1.5 py-0.5 rounded-xs text-[10px] font-mono font-black tabular-nums leading-none ${
                          isSelected ? '' : 'bg-white/15 text-current'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                    {!isEditMode && isSelected && (
                      <span
                        style={{ backgroundColor: sidebarAccent }}
                        className="w-1.5 h-1.5 rounded-full shrink-0"
                      />
                    )}
                  </span>
                </button>

                {isEditMode && (
                  <div className="flex flex-col shrink-0">
                    <button
                      type="button"
                      disabled={index === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveBlock(containerId, defaultZoneIds, zoneId, 'up');
                      }}
                      title="Subir ítem"
                      className="p-0.5 hover:bg-white/20 rounded-xs disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowUp className="w-2.5 h-2.5 text-[#FDB813]" />
                    </button>
                    <button
                      type="button"
                      disabled={index === visibleItems.length - 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        moveBlock(containerId, defaultZoneIds, zoneId, 'down');
                      }}
                      title="Bajar ítem"
                      className="p-0.5 hover:bg-white/20 rounded-xs disabled:opacity-25 cursor-pointer"
                    >
                      <ArrowDown className="w-2.5 h-2.5 text-[#FDB813]" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
