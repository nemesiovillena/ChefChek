import { Prisma, WebMenu, WebMenuGroup } from "@prisma/client";
import {
  PosProductForWeb,
  priceDiffersFromPos,
  ResolvedPrice,
  resolvePrice,
} from "../carta/web-carta-resolvers";
import { menuIsCurrent } from "./web-menu-content";

export type PosRef = PosProductForWeb & {
  id: string;
  code: string;
  name: string;
};

/** Menú tal como lo ve el panel. */
export interface MenuView {
  id: string;
  groupId: string | null;
  name: string;
  slug: string;
  label: string | null;
  photoUrl: string | null;
  posProduct: { id: string; code: string; name: string } | null;
  manualPrice: number | null;
  price: ResolvedPrice;
  differsFromPos: boolean;
  availabilityTag: string | null;
  info: string | null;
  schedule: string | null;
  weekDays: number[];
  startDate: string | null;
  endDate: string | null;
  descriptionHtml: string | null;
  pdfUrl: string | null;
  visible: boolean;
  order: number;
  translations: Prisma.JsonValue;
  /** Sale en la web: visible, en fecha y con su menú del TPV de alta. */
  published: boolean;
}

export interface GroupView {
  id: string;
  name: string;
  description: string | null;
  hasPassword: boolean;
  visible: boolean;
  order: number;
  translations: Prisma.JsonValue;
}

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export function toMenuView(
  m: WebMenu,
  pos: PosRef | null,
  today: Date,
): MenuView {
  const manualPrice = m.manualPrice === null ? null : Number(m.manualPrice);
  const price = resolvePrice(manualPrice, pos);
  return {
    id: m.id,
    groupId: m.groupId,
    name: m.name,
    slug: m.slug,
    label: m.label,
    photoUrl: m.photoUrl,
    posProduct: pos && { id: pos.id, code: pos.code, name: pos.name },
    manualPrice,
    price,
    differsFromPos: priceDiffersFromPos(price),
    availabilityTag: m.availabilityTag,
    info: m.info,
    schedule: m.schedule,
    weekDays: m.weekDays,
    startDate: day(m.startDate),
    endDate: day(m.endDate),
    descriptionHtml: m.descriptionHtml,
    pdfUrl: m.pdfUrl,
    visible: m.visible,
    order: m.order,
    translations: m.translations,
    published: m.visible && price.available && menuIsCurrent(m.endDate, today),
  };
}

export function toGroupView(g: WebMenuGroup): GroupView {
  return {
    id: g.id,
    name: g.name,
    description: g.description,
    hasPassword: !!g.passwordHash,
    visible: g.visible,
    order: g.order,
    translations: g.translations,
  };
}

/** Tarjeta de un menú en el listado de la web: sin ids internos ni datos del TPV. */
export interface PublicMenuCard {
  slug: string;
  name: string;
  label: string | null;
  photoUrl: string | null;
  price: number | null;
  availabilityTag: string | null;
  startDate: string | null;
  endDate: string | null;
  translations: Prisma.JsonValue;
}

export interface PublicMenuDetail extends PublicMenuCard {
  info: string | null;
  schedule: string | null;
  weekDays: number[];
  descriptionHtml: string | null;
  pdfUrl: string | null;
  /** Está en un grupo con contraseña: la web no la deja indexar. */
  private: boolean;
}

export interface PublicMenuGroup {
  id: string;
  name: string;
  description: string | null;
  translations: Prisma.JsonValue;
  locked: boolean;
  /** Vacío si está bloqueado: se piden con la contraseña. */
  menus: PublicMenuCard[];
}

export function toPublicCard(v: MenuView): PublicMenuCard {
  return {
    slug: v.slug,
    name: v.name,
    label: v.label,
    photoUrl: v.photoUrl,
    price: v.price.amount,
    availabilityTag: v.availabilityTag,
    startDate: v.startDate,
    endDate: v.endDate,
    translations: v.translations,
  };
}

export function toPublicDetail(
  v: MenuView,
  isPrivate: boolean,
): PublicMenuDetail {
  return {
    ...toPublicCard(v),
    info: v.info,
    schedule: v.schedule,
    weekDays: v.weekDays,
    descriptionHtml: v.descriptionHtml,
    pdfUrl: v.pdfUrl,
    private: isPrivate,
  };
}

/**
 * Menús publicados para la web: los sueltos, y los grupos visibles con algún
 * menú publicado. Un grupo con contraseña sale bloqueado y sin sus menús.
 */
export function toPublicMenus(
  groups: WebMenuGroup[],
  menus: MenuView[],
): { menus: PublicMenuCard[]; groups: PublicMenuGroup[] } {
  const published = menus
    .filter((m) => m.published)
    .sort((a, b) => a.order - b.order);
  const visibleGroups = groups
    .filter((g) => g.visible)
    .sort((a, b) => a.order - b.order);
  const groupIds = new Set(groups.map((g) => g.id));
  return {
    // Un menú de un grupo oculto no sale suelto: sigue siendo de ese grupo.
    menus: published
      .filter((m) => !m.groupId || !groupIds.has(m.groupId))
      .map(toPublicCard),
    groups: visibleGroups
      .map((g) => {
        const own = published.filter((m) => m.groupId === g.id);
        return {
          id: g.id,
          name: g.name,
          description: g.description,
          translations: g.translations,
          locked: !!g.passwordHash,
          menus: g.passwordHash ? [] : own.map(toPublicCard),
          count: own.length,
        };
      })
      .filter((g) => g.count > 0)
      .map(({ count: _count, ...g }) => g),
  };
}
