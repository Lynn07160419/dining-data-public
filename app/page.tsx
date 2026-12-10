"use client";

import { useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import DiningMap, { type DiningMapPoint } from "./dining-map";
import WebSelect from "./web-select";
import FoodRecommendationPanel from "./food-recommendation-panel";
import OutsideFoodPanel from "./outside-food-panel";
import { findDiningPlace, formatDistance, nearestOutlets, outletsAtDiningPlace, requestDiningLocation, searchDiningOutlets, type GeoPoint, type SearchableOutlet } from "./dining-geo";
import { combineDiningSearch, dishAvailabilityLabel, dishPlaceLabel, resolveDishOutlet, searchDishCatalog, sortDishResults, type Dish, type DishCatalog } from "./dish-search";
import { loadDishCatalog } from "./progressive-catalog";
import { scheduleMapWarmup, warmMapResources } from "./map-resources";

type Period = { start: string; end: string; label?: string };
type DatedSchedule = { from: string; through: string; periods: Period[] };
type SourceLink = { url: string; label: string };
type Campus = "燕园校区" | "学院路校区" | "新燕园校区" | "昌平 200 号校区";
type Outlet = {
  hall: string;
  outlet?: string;
  campus?: Campus;
  periods: Period[];
  weekendPeriods?: Period[];
  saturdayPeriods?: Period[];
  sundayPeriods?: Period[];
  datedSchedules?: DatedSchedule[];
  note?: string;
  location?: string;
  uncertain?: boolean;
  renovationFrom?: string;
  renovationText?: string;
  announcementFrom?: string;
  openingFrom?: string;
  pending?: boolean;
  scheduleLabel?: string;
  reservationOnlyOutsidePeriods?: boolean;
  visitor?: boolean;
  visitorPrimary?: boolean;
  visitorRule?: "all" | "dinner-weekend";
  visitorNote?: string;
  visitorOutlet?: string;
  sources?: SourceLink[];
};

const p = (start: string, end: string, label?: string): Period => ({ start, end, label });
const AUTUMN_TERM_START = "2026-09-07";
const NOTICE_DATE = "2026-08-17";
const INITIAL_QUERY_DATE = "2026-09-14";
const INITIAL_QUERY_TIME = "12:00";
const MEETING_DINING_SOURCE = { url: "https://mp.weixin.qq.com/s/IPVA68Ro01DL0Hr38WDMCw", label: "餐厅官方介绍" };
const TEACHER_HANDBOOK_SOURCE = { url: "https://hr.pku.edu.cn/docs/2026-09/ae78f38e870e46338ff521605b8d4c32.pdf#page=127", label: "校方餐饮服务指南（PDF）" };
const RENOVATION_TEXT = "2026 年 9 月 7 日起停业改造，工期预计半年；具体恢复时间另行通知";
const CAMPUS_ORDER: Campus[] = ["燕园校区", "学院路校区", "新燕园校区", "昌平 200 号校区"];
const CAMPUS_LABELS: Record<Campus, string> = { "燕园校区": "燕园", "学院路校区": "学院路", "新燕园校区": "新燕园", "昌平 200 号校区": "昌平200号" };
const VIEW_TABS = [
  { id: "all", label: "查食堂" },
  { id: "recommend", label: "吃什么" },
  { id: "wheel", label: "转盘" },
] as const;
type GuideView = (typeof VIEW_TABS)[number]["id"];
const campusOf = (outlet: Outlet): Campus => outlet.campus ?? "燕园校区";

const outlets: Outlet[] = [
  { hall: "学一食堂", periods: [p("06:50", "08:30", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "18:30", "晚餐")], note: "值班餐延长至 9:00、13:30、19:00；值班餐均在中厅档口开放，不含节假日" },
  { hall: "学一食堂", outlet: "中厅值班餐", periods: [p("08:30", "09:00", "早餐延时"), p("13:00", "13:30", "午餐延时"), p("18:30", "19:00", "晚餐延时")], note: "仅值班餐开放，法定节假日不供应" },
  { hall: "家园食堂", outlet: "一层", periods: [p("07:00", "10:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")], note: "午餐值班餐延长至 13:30" },
  { hall: "家园食堂", outlet: "二层", periods: [p("11:00", "13:30", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "家园食堂", outlet: "三层", periods: [p("10:00", "22:00", "全天")] },
  { hall: "家园食堂", outlet: "四层（普通食堂）", periods: [p("10:00", "22:00", "全天")], visitor: true, visitorPrimary: true, visitorRule: "all", visitorOutlet: "四层（普通食堂）", visitorNote: "同层小北面包房 10:00—22:00、愉火锅 11:00—22:00" },
  { hall: "家园食堂", outlet: "四层（小北面包房）", periods: [p("10:00", "22:00", "全天")], visitor: true, visitorPrimary: false, visitorRule: "all", visitorNote: "位于家园四层；校外游客可用" },
  { hall: "家园食堂", outlet: "四层愉火锅", periods: [p("11:00", "22:00", "午晚餐")], visitor: true, visitorPrimary: false, visitorRule: "all", visitorNote: "位于家园四层；校外游客可用" },
  { hall: "家园食堂", outlet: "咖啡厅（地下一层）", periods: [p("07:00", "23:00", "全天")] },
  { hall: "学五食堂", outlet: "面食、西餐米粉、快餐", periods: [p("07:00", "21:30", "全天")] },
  { hall: "学五食堂", outlet: "中式快餐、快餐小吃", periods: [p("10:00", "21:30", "午晚餐")] },
  { hall: "学五食堂", outlet: "麻辣烫", periods: [p("10:30", "22:30", "午晚餐")] },
  { hall: "燕南美食", outlet: "一层", periods: [p("06:50", "09:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "燕南美食", outlet: "B1", periods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "燕南美食", outlet: "咖啡厅", periods: [p("07:30", "22:00", "全天")] },
  { hall: "艺园食堂", outlet: "二层", periods: [p("11:00", "14:00", "午餐"), p("17:00", "24:00", "晚餐")], visitor: true, visitorRule: "all", visitorNote: "游客开放：午餐及晚餐" },
  { hall: "艺园食堂", outlet: "一层（承接勺园部分服务）", periods: [p("07:00", "09:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")], note: "勺园食堂改造期间，部分服务由艺园食堂一层承接" },
  { hall: "勺园食堂", outlet: "一层", periods: [p("06:45", "08:30", "早餐"), p("11:00", "13:30", "午餐"), p("17:00", "19:00", "晚餐")], weekendPeriods: [p("06:45", "08:30", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")], renovationFrom: AUTUMN_TERM_START, renovationText: RENOVATION_TEXT, note: "周六、日午餐闭餐时间为 13:00" },
  { hall: "勺园食堂", outlet: "二层", periods: [p("11:00", "13:30", "午餐"), p("17:00", "19:00", "晚餐")], weekendPeriods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")], renovationFrom: AUTUMN_TERM_START, renovationText: RENOVATION_TEXT, note: "周六、日午餐闭餐时间为 13:00", visitor: true, visitorRule: "dinner-weekend", visitorNote: "游客开放：工作日仅晚餐；周末午餐及晚餐" },
  { hall: "勺园食堂", outlet: "教师餐厅", periods: [p("11:00", "13:30", "午餐"), p("17:00", "19:00", "晚餐")], renovationFrom: AUTUMN_TERM_START, renovationText: RENOVATION_TEXT },
  { hall: "松林快餐", periods: [p("06:30", "14:00", "早午餐"), p("16:00", "21:30", "晚餐")] },
  { hall: "农园食堂", outlet: "一层", periods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "农园食堂", outlet: "二层", periods: [p("07:00", "08:30", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "农园食堂", outlet: "三层", periods: [p("11:00", "14:00", "午餐"), p("17:00", "21:00", "晚餐")] },
  { hall: "佟园食堂", periods: [p("07:00", "09:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "20:00", "晚餐")], note: "平日晚餐通常延长至 22:00" },
  { hall: "中关园食堂", periods: [p("07:00", "08:30", "早餐"), p("10:50", "13:30", "午餐"), p("16:50", "19:00", "晚餐")] },
  { hall: "畅春园食堂", outlet: "一层", periods: [p("06:50", "08:30", "早餐"), p("11:00", "13:30", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "畅春园食堂", outlet: "三层", periods: [p("11:00", "14:00", "午餐"), p("17:00", "21:00", "晚餐")], visitor: true, visitorRule: "all", visitorNote: "游客开放：午餐及晚餐" },
  { hall: "成府园食堂", periods: [p("07:00", "09:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "馨园食堂", campus: "新燕园校区", periods: [p("07:00", "09:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")], sources: [{ url: "https://cyzx.pku.edu.cn/fwzn/74317312d14a4988bc38eff6f5c8b851.htm", label: "查看校方常规开餐表" }] },
  { hall: "勺园中餐厅", location: "勺园 7 号楼正大国际中心一层", periods: [p("07:00", "09:00", "早餐"), p("11:00", "14:00", "午餐"), p("17:00", "21:00", "晚餐")], note: "点菜大厅及 12 间包间", visitor: true, visitorRule: "all", visitorNote: "游客开放：早餐、午餐及晚餐", sources: [MEETING_DINING_SOURCE] },
  { hall: "勺园西餐厅", location: "勺园 6 号楼西侧", periods: [p("11:00", "21:00", "营业")], visitor: true, visitorRule: "all", visitorNote: "游客开放：11:00—21:00", sources: [MEETING_DINING_SOURCE] },
  { hall: "怡园中餐厅", outlet: "一层", location: "中关新园 2 号楼一层", periods: [p("11:00", "14:00", "午餐"), p("17:00", "21:00", "晚餐")], note: "淮扬菜、意境创意菜", sources: [MEETING_DINING_SOURCE] },
  { hall: "时光西餐厅", outlet: "二层", location: "中关新园 2 号楼二层", periods: [p("06:30", "09:30", "住宿宾客早餐")], reservationOnlyOutsidePeriods: true, note: "自助早餐主要面向住宿宾客；午晚餐仅在有团体预订时开餐。预订：010-62752236", sources: [MEETING_DINING_SOURCE] },
  { hall: "和园餐厅", outlet: "二层", location: "中关新园 2 号楼二层", periods: [p("07:00", "09:00", "住宿宾客早餐")], reservationOnlyOutsidePeriods: true, note: "自助早餐主要面向住宿宾客；午晚餐仅在有团体预订时开餐。预订：010-62752236", sources: [TEACHER_HANDBOOK_SOURCE, MEETING_DINING_SOURCE] },
  { hall: "昌平校区 200 号食堂", campus: "昌平 200 号校区", periods: [p("07:00", "08:30", "早餐"), p("11:00", "12:30", "午餐"), p("17:00", "18:30", "晚餐")] },
  { hall: "校内餐车", outlet: "二教北侧", location: "二教北侧", periods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "校内餐车", outlet: "小北餐车", location: "文史楼东侧", periods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "校内餐车", outlet: "理教西侧", location: "理教西侧", periods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "校内餐车", outlet: "东门餐车", location: "金光楼南侧（东门附近）", periods: [p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "跃进厅", outlet: "一层学生食堂", campus: "学院路校区", location: "跃进厅一楼", periods: [p("06:30", "09:00", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")] },
  { hall: "跃进厅", outlet: "二层餐厅", campus: "学院路校区", location: "跃进厅二楼", periods: [p("06:30", "08:40", "早餐"), p("11:00", "13:30", "午餐"), p("17:00", "19:30", "晚餐"), p("19:30", "21:00", "夜间小吃")], note: "19:30—21:00 仅小吃档口营业" },
  { hall: "跃进厅", outlet: "三层教师餐厅", campus: "学院路校区", location: "跃进厅三楼", periods: [p("06:30", "09:00", "早餐"), p("11:00", "13:30", "午餐"), p("17:00", "19:30", "晚餐")], visitor: true, visitorRule: "all", visitorNote: "医学部仅跃进厅三层对校外游客开放" },
  { hall: "跃进厅", outlet: "三层中餐厅", campus: "学院路校区", location: "跃进厅三楼", periods: [p("11:00", "14:00", "午餐"), p("17:00", "21:00", "晚餐")], visitor: true, visitorRule: "all", visitorNote: "医学部仅跃进厅三层对校外游客开放" },
  { hall: "学7餐厅", campus: "学院路校区", location: "7 号楼一层", periods: [p("06:30", "08:40", "早餐"), p("11:00", "13:00", "午餐"), p("17:00", "19:00", "晚餐")], note: "清真餐厅（亦称清真食堂）" },
  { hall: "德园餐厅", campus: "学院路校区", location: "好邻居超市北侧", periods: [p("06:30", "13:30", "供餐"), p("13:30", "17:00", "部分餐品"), p("17:00", "19:30", "供餐"), p("19:30", "22:00", "部分餐品")] },
  { hall: "禾园食堂", campus: "学院路校区", location: "5 区 22 幢二层（好邻居超市二层）", periods: [p("06:30", "08:40", "早餐"), p("11:00", "13:30", "午餐"), p("17:00", "19:30", "晚餐")], note: "快乐食间餐厅现已升级为禾园食堂", sources: [{ url: "https://mp.weixin.qq.com/s/SNzQW7Lg7h-Hp3xJ3unh4Q", label: "查看禾园开业信息" }] },
  { hall: "护理楼餐车", campus: "学院路校区", location: "护理楼", periods: [p("07:00", "08:00", "早餐"), p("11:00", "11:30", "午餐"), p("17:00", "18:00", "晚餐")], saturdayPeriods: [], sundayPeriods: [], scheduleLabel: "周一至周五 · 早餐 07:00—08:00 · 午餐 11:00—11:30 · 晚餐 17:00—18:00", note: "周末及法定节假日不营业" },
  { hall: "面包房", campus: "学院路校区", periods: [p("10:30", "13:00", "午餐"), p("16:00", "19:00", "晚餐")], saturdayPeriods: [], scheduleLabel: "周日及周一至周五 · 午餐 10:30—13:00 · 晚餐 16:00—19:00", note: "周六休息，其他时间正常营业" },
];

function localISODate(date = new Date()) {
  return new Date(date.getTime() + 8 * 60 * 60_000).toISOString().slice(0, 10);
}
function localTime(date = new Date()) { return new Date(date.getTime() + 8 * 60 * 60_000).toISOString().slice(11, 16); }
function isQueryDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}
function isQueryTime(value: string) { return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value); }
function prefersReducedMotion() { return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
function scrollToElement(element: HTMLElement | null, block: ScrollLogicalPosition = "start") { element?.scrollIntoView({ behavior: prefersReducedMotion() ? "instant" : "smooth", block }); }
function minutes(value: string) { const [h, m] = value.split(":").map(Number); return h * 60 + m; }
function formatISODate(value?: string) { if (!value) return ""; const [, month, day] = value.split("-").map(Number); return `${month} 月 ${day} 日`; }
function scheduleText(periods: Period[]) { return periods.map((x) => `${x.label ? `${x.label} ` : ""}${x.start}—${x.end}`).join(" · "); }
function locationAddsDetail(item: Outlet) {
  if (!item.location || item.location === campusOf(item)) return false;
  const normalize = (text: string) => text.replaceAll("楼", "层").replace(/\s/g, "");
  return !normalize(`${item.hall}${item.outlet ?? ""}`).includes(normalize(item.location));
}

function titleOutletFor(item: Outlet, visitorMode = false) {
  const label = visitorMode && item.visitorOutlet ? item.visitorOutlet : item.outlet;
  if (!label) return "";
  const unique = outlets.filter((outlet) => outlet.hall === item.hall && campusOf(outlet) === campusOf(item)).length === 1;
  return unique && /^[一二三四五六七八九\d]+层$/.test(label) && item.location?.includes(label) ? "" : label;
}

type Result = Outlet & { state: "open" | "later" | "finished" | "closed" | "renovation" | "upcoming" | "pending" | "uncertain" | "reservation"; next?: Period; distanceMeters?: number };
type DishResult = Dish & { availability?: Result; distanceMeters?: number };

type FoodNote = {
  id: string;
  hall: string;
  floor: string;
  dish: string;
  price: number | null;
  remark: string;
  author: string;
  createdAt: string;
  updatedAt: string;
};

type FoodWheel = {
  title: string;
  ownerName: string;
  allowGuestEdits: boolean;
  canEdit: boolean;
  isOwner: boolean;
  ownerSetupRequired: boolean;
};

type FoodWheelPayload = {
  wheel: FoodWheel;
  notes: FoodNote[];
};

const FOOD_NOTES_KEY = "pku-food-notes-v1";
const FOOD_NOTES_SYNC_CODE_KEY = "pku-food-notes-sync-code-v1";
const FOOD_NOTES_GUEST_NAME_KEY = "pku-food-notes-guest-name-v1";
const HALL_GROUPS: { campus: Campus; halls: string[] }[] = [
  { campus: "燕园校区", halls: ["学一食堂", "家园食堂", "学五食堂", "燕南美食", "艺园食堂", "勺园食堂", "松林快餐", "农园食堂", "佟园食堂", "中关园食堂", "畅春园食堂", "成府园食堂", "勺园中餐厅", "勺园西餐厅", "怡园中餐厅", "时光西餐厅", "和园餐厅", "校内餐车"] },
  { campus: "学院路校区", halls: ["跃进厅", "学7餐厅", "德园餐厅", "禾园食堂", "护理楼餐车", "面包房"] },
  { campus: "新燕园校区", halls: ["馨园食堂"] },
  { campus: "昌平 200 号校区", halls: ["昌平校区 200 号食堂"] },
];
const FLOOR_OPTIONS: Record<string, string[]> = {
  "学一食堂": ["中厅值班餐"],
  "家园食堂": ["一层", "二层", "三层", "四层（普通食堂）", "四层（小北面包房）", "四层愉火锅", "咖啡厅（地下一层）"],
  "学五食堂": ["面食、西餐米粉、快餐", "中式快餐、快餐小吃", "麻辣烫"],
  "燕南美食": ["一层", "B1", "咖啡厅"],
  "艺园食堂": ["一层", "二层"],
  "勺园食堂": ["一层", "二层", "教师餐厅"],
  "农园食堂": ["一层", "二层", "三层"],
  "畅春园食堂": ["一层", "三层"],
  "勺园中餐厅": ["点菜大厅", "自助餐厅", "雅间 / 包间"],
  "勺园西餐厅": ["西餐厅", "咖啡吧"],
  "怡园中餐厅": ["一层"],
  "时光西餐厅": ["二层"],
  "和园餐厅": ["二层"],
  "校内餐车": ["二教北侧", "文史楼东侧（小北餐车）", "理教西侧", "金光楼南侧（东门附近）"],
  "跃进厅": ["一层学生食堂", "二层餐厅", "三层教师餐厅", "三层中餐厅"],
};
const WHEEL_COLORS = ["#8b3444", "#c3a676", "#b8737c", "#d8c7ad", "#a25865", "#c99b93", "#755052", "#b6a28b"];
const WHEEL_START_ANGLE = -90;
const WHEEL_SPIN_DURATION = 2200;

function wheelLandingRotation(currentRotation: number, itemCount: number, selectedIndex: number) {
  const step = 360 / itemCount;
  const segmentCenter = WHEEL_START_ANGLE + (selectedIndex + 0.5) * step;
  const centerAtPointer = ((-segmentCenter % 360) + 360) % 360;
  return Math.ceil(currentRotation / 360) * 360 + 1440 + centerAtPointer;
}

function releasePasswordFocus() {
  if (typeof document === "undefined") return;
  const activeElement = document.activeElement;
  if (activeElement instanceof HTMLInputElement && activeElement.type === "password") {
    activeElement.blur();
  }
}

class FoodNotesApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "FoodNotesApiError";
    this.status = status;
  }
}

function normalizedNoteFloor(hall: string, floor: string) {
  return hall === "学五食堂" && floor === "面食、西餐米粉、二层快餐" ? "面食、西餐米粉、快餐" : floor;
}

function validFoodNotes(value: unknown): FoodNote[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): FoodNote[] => {
    if (!item || typeof item !== "object") return [];
    const note = item as Partial<FoodNote>;
    const price = note.price == null || String(note.price).trim() === "" ? null : Number(note.price);
    const valid = typeof note.id === "string"
      && typeof note.hall === "string"
      && typeof note.floor === "string"
      && typeof note.dish === "string"
      && (price === null || (Number.isFinite(price) && price >= 0 && price <= 9999))
      && typeof note.remark === "string"
      && typeof note.createdAt === "string";
    if (!valid) return [];
    return [{
      id: note.id as string,
      hall: note.hall as string,
      floor: normalizedNoteFloor(note.hall as string, note.floor as string),
      dish: note.dish as string,
      price,
      remark: note.remark as string,
      author: typeof note.author === "string" ? note.author : "",
      createdAt: note.createdAt as string,
      updatedAt: typeof note.updatedAt === "string" ? note.updatedAt : note.createdAt as string,
    }];
  }).slice(0, 300);
}

function readLegacyFoodNotes(): FoodNote[] {
  try {
    return validFoodNotes(JSON.parse(window.localStorage.getItem(FOOD_NOTES_KEY) || "[]"));
  } catch {
    return [];
  }
}

function validFoodWheel(value: unknown): FoodWheel | null {
  if (!value || typeof value !== "object") return null;
  const wheel = value as Partial<FoodWheel>;
  if (typeof wheel.title !== "string" || typeof wheel.ownerName !== "string") return null;
  return {
    title: wheel.title,
    ownerName: wheel.ownerName,
    allowGuestEdits: wheel.allowGuestEdits === true,
    canEdit: wheel.canEdit === true,
    isOwner: wheel.isOwner === true,
    ownerSetupRequired: wheel.ownerSetupRequired === true,
  };
}

async function parseFoodWheelResponse(response: Response): Promise<FoodWheelPayload> {
  const payload = await response.json().catch(() => ({})) as { wheel?: unknown; notes?: unknown; error?: string };
  if (!response.ok) throw new FoodNotesApiError(payload.error || "暂时无法连接转盘同步服务。", response.status);
  const wheel = validFoodWheel(payload.wheel);
  if (!wheel) throw new FoodNotesApiError("服务器返回的转盘信息不完整。", 502);
  return { wheel, notes: validFoodNotes(payload.notes) };
}

async function requestFoodWheel(syncCode: string, ownerCode = "", init?: RequestInit, path = "/api/food-notes"): Promise<FoodWheelPayload> {
  const headers = new Headers(init?.headers);
  headers.set("X-Sync-Code", encodeURIComponent(syncCode));
  if (ownerCode) headers.set("X-Owner-Code", encodeURIComponent(ownerCode));
  if (init?.body) headers.set("Content-Type", "application/json");

  const response = await fetch(path, {
    ...init,
    headers,
    cache: "no-store",
    signal: init?.signal ?? AbortSignal.timeout(15_000),
  }).catch((error: unknown) => {
    throw new FoodNotesApiError(error instanceof Error && /timeout|abort/i.test(error.name) ? "连接超时，请重试。" : "暂时无法连接转盘，请检查网络后重试。", 0);
  });
  return parseFoodWheelResponse(response);
}

async function createFoodWheel(input: { syncCode: string; ownerCode: string; title: string; ownerName: string }): Promise<FoodWheelPayload> {
  const response = await fetch("/api/food-wheels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new FoodNotesApiError("暂时无法创建转盘，请检查网络后重试。", 0); });
  return parseFoodWheelResponse(response);
}

function periodsForDay(outlet: Outlet, date: string, dayOfWeek: number) {
  const datedSchedule = outlet.datedSchedules?.find((schedule) => date >= schedule.from && date <= schedule.through);
  if (datedSchedule) return { periods: datedSchedule.periods, dayClosed: datedSchedule.periods.length === 0 };
  if (dayOfWeek === 6 && outlet.saturdayPeriods !== undefined) return { periods: outlet.saturdayPeriods, dayClosed: outlet.saturdayPeriods.length === 0 };
  if (dayOfWeek === 0 && outlet.sundayPeriods !== undefined) return { periods: outlet.sundayPeriods, dayClosed: outlet.sundayPeriods.length === 0 };
  if ([0, 6].includes(dayOfWeek) && outlet.weekendPeriods !== undefined) return { periods: outlet.weekendPeriods, dayClosed: outlet.weekendPeriods.length === 0 };
  return { periods: outlet.periods, dayClosed: false };
}

function evaluate(outlet: Outlet, date: string, time: string, dayOfWeek: number, visitorMode = false): Result {
  const weekend = [0, 6].includes(dayOfWeek);
  const daySchedule = periodsForDay(outlet, date, dayOfWeek);
  const regularPeriods = daySchedule.periods;
  const periods = visitorMode && outlet.visitorRule === "dinner-weekend" && !weekend
    ? regularPeriods.filter((period) => period.label?.includes("晚餐"))
    : regularPeriods;
  const prepared = { ...outlet, periods };
  if (outlet.renovationFrom && date >= outlet.renovationFrom) return { ...prepared, state: "renovation" };
  if (outlet.openingFrom && date < outlet.openingFrom) return { ...prepared, state: "upcoming" };
  if (outlet.pending) return { ...prepared, state: "pending" };
  if (outlet.uncertain) return { ...prepared, state: "uncertain" };
  if (daySchedule.dayClosed) return { ...prepared, state: "closed" };
  const now = minutes(time);
  const current = periods.find((x) => now >= minutes(x.start) && now < minutes(x.end));
  if (current) return { ...prepared, state: "open", next: current };
  const next = periods.find((x) => minutes(x.start) > now);
  if (!next && outlet.reservationOnlyOutsidePeriods) return { ...prepared, state: "reservation" };
  return { ...prepared, state: next ? "later" : "finished", next };
}

const stateLabels = { open: "正在开餐", later: "稍后开餐", finished: "今日结束", closed: "今日休息", renovation: "改造停业", upcoming: "即将营业", pending: "", uncertain: "", reservation: "需预订" };

type FoodAvailability = { tone: "open" | "closed" | "unknown"; label: string };

function availabilityForNote(note: Pick<FoodNote, "hall" | "floor">, date: string, time: string, dayOfWeek: number): FoodAvailability | null {
  const hallOutlets = outlets.filter((outlet) => outlet.hall === note.hall);
  if (!hallOutlets.length) return null;
  const floor = normalizedNoteFloor(note.hall, note.floor).trim();
  const exact = hallOutlets.find((outlet) => floor && [outlet.outlet, outlet.location].includes(floor));
  const outlet = exact ?? resolveDishOutlet({ hall: note.hall, campus: campusOf(hallOutlets[0]), floor: floor || null, window: floor || null }, hallOutlets);
  if (!outlet) return null;
  const result = evaluate(outlet, date, time, dayOfWeek);
  const label = dishAvailabilityLabel(result);
  return label ? { tone: result.state === "open" ? "open" : "closed", label } : null;
}

function nearbyDiningResults(items: Result[], position: GeoPoint | null, onlyOpen: boolean): Result[] {
  const visible = onlyOpen ? items.filter((item) => item.state === "open") : items;
  return position ? nearestOutlets(visible, position) : visible;
}

export default function Home() {
  const [date, setDate] = useState(INITIAL_QUERY_DATE);
  const [time, setTime] = useState(INITIAL_QUERY_TIME);
  const [dateDraft, setDateDraft] = useState(INITIAL_QUERY_DATE);
  const [timeDraft, setTimeDraft] = useState(INITIAL_QUERY_TIME);
  const [liveNow, setLiveNow] = useState(true);
  const [campus, setCampus] = useState<Campus | "all">("all");
  const [visitorMode, setVisitorMode] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [wheelTimeOpen, setWheelTimeOpen] = useState(false);
  const [recommendOpen, setRecommendOpen] = useState(false);
  const [outsideDining, setOutsideDining] = useState(false);
  const [outsideHasOpened, setOutsideHasOpened] = useState(false);
  const [query, setQuery] = useState("");
  const deferredQuery = useDeferredValue(query);
  const hasQuery = !!query.trim();
  const [dishCatalog, setDishCatalog] = useState<DishCatalog | null>(null);
  const [catalogState, setCatalogState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [catalogRetry, setCatalogRetry] = useState(0);
  const catalogRequest = useRef<{ controller: AbortController; attempt: number } | null>(null);
  const [sortMode, setSortMode] = useState<"status" | "distance">("status");
  const [nearbyOpenOnly, setNearbyOpenOnly] = useState(false);
  const [position, setPosition] = useState<GeoPoint | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState("");
  const [mapOpen, setMapOpen] = useState(false);
  const [mapHasOpened, setMapHasOpened] = useState(false);
  useEffect(() => {
    const section = document.getElementById("dining-map-section");
    if (section) return scheduleMapWarmup(section);
  }, []);
  const [mapFocus, setMapFocus] = useState<{ placeId: string; request: number } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const selectCampus = (next: Campus | "all") => { if (next !== campus) setMapFocus(null); setCampus(next); };
  const selectQuery = (next: string) => { if (next !== query) setMapFocus(null); setQuery(next); };
  const selectSort = (next: "status" | "distance") => { if (next !== sortMode) setMapFocus(null); setSortMode(next); };
  const selectOpenOnly = (next: boolean) => { if (next !== nearbyOpenOnly) setMapFocus(null); setNearbyOpenOnly(next); };
  const openMap = useCallback(() => { setMapHasOpened(true); setMapOpen(true); }, []);
  const selectDate = useCallback((next: string) => {
    setDate(next);
    setMapFocus((current) => {
      if (!current) return current;
      const stillVisible = outlets.some((outlet) => (!outlet.announcementFrom || next >= outlet.announcementFrom)
        && (campus === "all" || campusOf(outlet) === campus)
        && (!visitorMode || (outlet.visitor && outlet.visitorPrimary !== false))
        && findDiningPlace(outlet)?.id === current.placeId);
      return stillVisible ? current : null;
    });
  }, [campus, visitorMode]);
  const locate = useCallback(async (sortByDistance = true) => {
    if (locating) return;
    setLocating(true);
    setLocationMessage("正在获取位置……");
    try {
      const nextPosition = await requestDiningLocation(navigator.geolocation);
      setPosition(nextPosition);
      if (sortByDistance) { if (sortMode !== "distance") setMapFocus(null); setSortMode("distance"); }
      openMap();
      setLocationMessage(sortByDistance ? "已定位 · 按直线距离排序" : "已定位");
    } catch (error) {
      setLocationMessage(error instanceof Error ? error.message : "暂时无法定位，请重试");
      if (!position && sortByDistance) { if (sortMode !== "status") setMapFocus(null); setSortMode("status"); }
    } finally { setLocating(false); }
  }, [locating, position, sortMode, openMap]);
  const activeView: GuideView = recommendOpen ? "recommend" : notesOpen ? "wheel" : "all";
  const selectView = (view: GuideView) => {
    setWheelTimeOpen(false);
    // 已经在“查食堂”时再点一次：回到顶部并聚焦搜索框（手机底部导航的常见用法）。
    if (view === "all" && activeView === "all") { searchInput.current?.focus({ preventScroll: true }); window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? "instant" : "smooth" }); return; }
    if (view === "recommend" && !recommendOpen) setMapFocus(null);
    setNotesOpen(view === "wheel");
    setRecommendOpen(view === "recommend");
  };
  const toggleVisitorMode = () => { setMapFocus(null); setVisitorMode((current) => !current); };
  const toggleNearby = () => {
    if (sortMode === "distance") { selectSort("status"); selectOpenOnly(false); return; }
    selectSort("distance");
    if (!position) void locate();
  };
  const navigateViews = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % VIEW_TABS.length;
    else if (event.key === "ArrowLeft") nextIndex = (index + VIEW_TABS.length - 1) % VIEW_TABS.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = VIEW_TABS.length - 1;
    else return;
    event.preventDefault();
    const nextView = VIEW_TABS[nextIndex].id;
    selectView(nextView);
    document.getElementById(`view-tab-${nextView}`)?.focus();
  };
  useEffect(() => {
    if (!liveNow) return;
    const tick = () => { const now = new Date(); selectDate(localISODate(now)); setDateDraft(localISODate(now)); setTime(localTime(now)); setTimeDraft(localTime(now)); };
    tick();
    const timer = window.setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, [liveNow, selectDate]);
  useEffect(() => {
    if (!hasQuery && (!recommendOpen || outsideDining)) return;
    const previous = catalogRequest.current;
    if (previous && !previous.controller.signal.aborted && previous.attempt === catalogRetry) return;
    previous?.controller.abort();
    const controller = new AbortController();
    catalogRequest.current = { controller, attempt: catalogRetry };
    setCatalogState("loading");
    loadDishCatalog(({ catalog, complete }) => {
      if (controller.signal.aborted) return;
      // A retry keeps already visible results until its stream catches up.
      setDishCatalog(old => !complete && old && old.records.length > catalog.records.length ? old : catalog);
      if (complete) setCatalogState("ready");
    }, controller.signal)
      .catch(() => { if (!controller.signal.aborted) setCatalogState("error"); });
    // Finish in the background when the visitor clears search or changes tabs.
  }, [hasQuery, recommendOpen, outsideDining, catalogRetry]);
  useEffect(() => () => { catalogRequest.current?.controller.abort(); }, []);
  const recommendationDishes = useMemo(() => (dishCatalog?.records ?? []).map(dish => {
    const outlet = resolveDishOutlet(dish, outlets);
    return { ...dish, availability: outlet ? evaluate(outlet, date, time, new Date(`${date}T12:00:00`).getDay(), false) : undefined };
  }), [dishCatalog, date, time]);
  const dayOfWeek = useMemo(() => new Date(`${date}T12:00:00`).getDay(), [date]);
  const visibleOutlets = useMemo(() => outlets.filter((outlet) => (!outlet.announcementFrom || date >= outlet.announcementFrom) && (campus === "all" || campusOf(outlet) === campus) && (!visitorMode || (outlet.visitor && outlet.visitorPrimary !== false))), [campus, date, visitorMode]);
  const eligibleDishes = useMemo(() => (dishCatalog?.records ?? []).filter((dish) =>
    (campus === "all" || dish.campus === campus) && (!visitorMode || !!resolveDishOutlet(dish, visibleOutlets))), [dishCatalog, campus, visitorMode, visibleOutlets]);
  const search = useMemo(() => {
    const halls = searchDiningOutlets(visibleOutlets, deferredQuery);
    return combineDiningSearch(
      catalogState !== "ready" && halls.fuzzy ? { items: [], fuzzy: false } : halls,
      searchDishCatalog(eligibleDishes, deferredQuery, catalogState === "ready"),
    );
  }, [visibleOutlets, eligibleDishes, deferredQuery, catalogState]);
  const matched = useMemo(() => {
    const evaluated = search.halls.map((outlet) => evaluate(outlet, date, time, dayOfWeek, visitorMode));
    return { items: sortMode === "distance" ? nearbyDiningResults(evaluated, position, nearbyOpenOnly) : evaluated, fuzzy: search.fuzzy };
  }, [search, date, time, dayOfWeek, visitorMode, sortMode, position, nearbyOpenOnly]);
  const dishResults = useMemo(() => {
    const evaluated: DishResult[] = search.dishes.map((dish) => {
      const outlet = resolveDishOutlet(dish, visibleOutlets);
      return { ...dish, availability: outlet ? evaluate(outlet, date, time, dayOfWeek, visitorMode) : undefined };
    });
    return sortDishResults(evaluated, sortMode, position, nearbyOpenOnly);
  }, [search, visibleOutlets, date, time, dayOfWeek, visitorMode, sortMode, position, nearbyOpenOnly]);
  const results = matched.items;
  const focusedPlace = mapFocus ? visibleOutlets.map(findDiningPlace).find((place) => place?.id === mapFocus.placeId) : undefined;
  const showOnMap = useCallback((item: SearchableOutlet) => {
    const place = findDiningPlace(item);
    if (!place) return;
    warmMapResources();
    setMapFocus((previous) => ({ placeId: place.id, request: (previous?.request ?? 0) + 1 }));
    openMap();
    requestAnimationFrame(() => {
      const section = document.getElementById("dining-map-section");
      scrollToElement(section);
      section?.querySelector<HTMLButtonElement>(".map-toggle")?.focus({ preventScroll: true });
    });
  }, [openMap]);
  const mapPoints = useMemo(() => {
    const points = new Map<string, DiningMapPoint>();
    const items = focusedPlace ? outletsAtDiningPlace(visibleOutlets, focusedPlace.id).map((outlet) => evaluate(outlet, date, time, dayOfWeek, visitorMode)) : [...results, ...dishResults.flatMap((dish) => dish.availability ? [dish.availability] : [])];
    for (const item of items) {
      const place = findDiningPlace(item);
      if (!place) continue;
      const key = place.mapGroup ?? place.id;
      const point = points.get(key) ?? { place, entries: [] };
      if (!point.entries.some((entry) => entry.hall === item.hall && entry.outlet === item.outlet)) point.entries.push({ hall: item.hall, outlet: item.outlet, state: item.state, stateLabel: stateLabels[item.state], schedule: scheduleText(item.periods) });
      points.set(key, point);
    }
    if (!focusedPlace) for (const dish of dishResults.filter((dish) => !dish.availability)) {
      const place = findDiningPlace(dish);
      if (!place) continue;
      const key = place.mapGroup ?? place.id;
      const point = points.get(key) ?? { place, entries: [] };
      const outlet = dish.floor ?? undefined;
      if (!point.entries.some((entry) => entry.hall === dish.hall && entry.outlet === outlet)) point.entries.push({ hall: dish.hall, outlet, state: "unknown", stateLabel: "", schedule: "" });
      points.set(key, point);
    }
    return [...points.values()];
  }, [results, dishResults, focusedPlace, visibleOutlets, date, time, dayOfWeek, visitorMode]);
  const groups = useMemo(() => ({
    open: results.filter((x) => x.state === "open"),
    later: results.filter((x) => x.state === "later"),
    unavailable: results.filter((x) => ["finished", "closed", "renovation", "upcoming", "pending", "uncertain", "reservation"].includes(x.state)),
  }), [results]);
  const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long" }).format(new Date(`${date}T12:00:00`));
  const resetNow = () => { const now = new Date(); setLiveNow(true); selectDate(localISODate(now)); setDateDraft(localISODate(now)); setTime(localTime(now)); setTimeDraft(localTime(now)); };
  const clearFilters = () => { selectQuery(""); selectCampus("all"); selectOpenOnly(false); searchInput.current?.focus(); };
  const queryFields = <div className="query-fields">
    <label><span>查询日期 <small className="query-weekday">{weekday}</small></span><input type="date" aria-label="查询日期" value={dateDraft} onChange={(e) => { const value = e.currentTarget.value; setLiveNow(false); setDateDraft(value); if (isQueryDate(value)) selectDate(value); }} onInput={(e) => { const value = e.currentTarget.value; setLiveNow(false); setDateDraft(value); if (isQueryDate(value)) selectDate(value); }} onBlur={() => setDateDraft(date)} /></label>
    <label>查询时间<input type="time" aria-label="查询时间（北京时间）" value={timeDraft} onChange={(e) => { const value = e.currentTarget.value; setLiveNow(false); setTimeDraft(value); if (isQueryTime(value)) setTime(value); }} onInput={(e) => { const value = e.currentTarget.value; setLiveNow(false); setTimeDraft(value); if (isQueryTime(value)) setTime(value); }} onBlur={() => setTimeDraft(time)} /></label>
    <button type="button" aria-label="回到此刻" aria-pressed={liveNow} onClick={resetNow}><svg className="query-reset-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="4" y="5" width="16" height="16" rx="3" /><path d="M8 3v4M16 3v4M4 10h16m-12 5 3 3 5-5" /></svg><span className="query-reset-label">{liveNow ? "此刻" : "回到此刻"}</span></button>
  </div>;
  // 手机端主页也用这个紧凑入口：平时只看"今天 15:51"，需要改时间时再打开弹窗。
  const timeTrigger = (extraClass = "") => <button type="button" className={`ghost-button wheel-time-trigger ${extraClass}`.trim()} aria-haspopup="dialog" aria-label={`${date} ${time}${liveNow ? "" : "，已指定时间"}，修改开餐时间`} onClick={() => setWheelTimeOpen(true)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg><span>{date === localISODate(new Date()) ? "今天" : date.slice(5).replace("-", "/")} {time}</span>{!liveNow && extraClass && <em>指定</em>}<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m5 3 5 5-5 5" /></svg></button>;

  return (
    <main className={notesOpen ? "wheel-screen" : undefined}>
      <header className="topbar">
        <h1 className="brand-heading" aria-label="饭桶北大">
          <svg className="brand-logo" viewBox="300 215 1640 365" width="328" height="73" aria-hidden="true" focusable="false">
            <image href="/assets/fantong-beida-wordmark.png" width="2172" height="724" />
          </svg>
        </h1>
        <nav className="main-nav" aria-label="用餐功能">
          <div className="view-switcher" role="tablist" aria-label="用餐视图">
            {VIEW_TABS.map((view, index) => <button
              key={view.id}
              id={`view-tab-${view.id}`}
              className="view-tab"
              type="button"
              role="tab"
              aria-selected={activeView === view.id}
              aria-controls="view-panel"
              tabIndex={activeView === view.id ? 0 : -1}
              onClick={() => selectView(view.id)}
              onKeyDown={(event) => navigateViews(event, index)}
            ><ViewIcon view={view.id} /><span>{view.label}</span></button>)}
          </div>
        </nav>
        <div className="topbar-time">{!(recommendOpen && outsideDining) && timeTrigger("hero-time-trigger")}</div>
      </header>

      {!notesOpen && <section className="hero">
        {!recommendOpen && <div className="dining-discovery" role="search" aria-label="菜品与食堂检索">
          <label className="dining-search-field"><span className="visually-hidden">查菜品 / 食堂</span><div className="dining-search-input"><svg className="search-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input ref={searchInput} type="search" aria-label="检索菜品或食堂" value={query} maxLength={80} placeholder="想吃什么？搜菜名或食堂" onChange={(event) => selectQuery(event.currentTarget.value)} onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) selectQuery(""); }} /></div></label>
        </div>}
        {!(recommendOpen && outsideDining) && <div className="filter-row">
          <div className="campus-filter" role="group" aria-label="选择校区">
            {(["all", ...CAMPUS_ORDER] as const).map((name, index) => <button id={`campus-tab-${index}`} className="chip campus-tab" type="button" key={name} aria-label={name === "all" ? "全部校区" : name} aria-pressed={campus === name} tabIndex={campus === name ? 0 : -1} onClick={() => selectCampus(name)} onKeyDown={(event) => {
              let next = index;
              if (event.key === "ArrowRight") next = (index + 1) % 5;
              else if (event.key === "ArrowLeft") next = (index + 4) % 5;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = 4;
              else return;
              event.preventDefault(); selectCampus(next === 0 ? "all" : CAMPUS_ORDER[next - 1]); document.getElementById(`campus-tab-${next}`)?.focus();
            }}>{name === "all" ? "全部校区" : CAMPUS_LABELS[name]}</button>)}
          </div>
          {!recommendOpen && <div className="filter-toggles" role="group" aria-label="更多筛选">
            <button type="button" className="chip chip-toggle" aria-label="结果排序：离我最近" aria-pressed={sortMode === "distance"} disabled={locating} onClick={toggleNearby}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg>{locating ? "定位中…" : "离我最近"}</button>
            {sortMode === "distance" && <button type="button" className="chip chip-toggle" aria-pressed={nearbyOpenOnly} onClick={() => selectOpenOnly(!nearbyOpenOnly)}>只看开餐中</button>}
            <button type="button" className="chip chip-toggle" aria-pressed={visitorMode} onClick={toggleVisitorMode}>校外游客可进</button>
          </div>}
        </div>}
        {!recommendOpen && <div className="discovery-feedback">
          {hasQuery && <p role="status">{query !== deferredQuery ? "正在查询……" : catalogState === "idle" || catalogState === "loading" ? dishResults.length ? `已找到 ${dishResults.length} 条菜品结果，继续加载中……` : "正在查询菜品，食堂结果可先查看……" : `${matched.fuzzy ? "近似匹配" : "找到"} ${[dishResults.length ? `${dishResults.length} 条菜品结果` : "", results.length ? `${results.length} 个食堂 / 档口` : ""].filter(Boolean).join("，") || "0 条结果"}`}<button type="button" onClick={() => { selectQuery(""); searchInput.current?.focus(); }}>清除检索</button></p>}
          {locationMessage && <p role="status">{locationMessage}{position && sortMode === "distance" && <><button type="button" onClick={() => { void locate(true); }}>更新位置</button><button type="button" onClick={() => { setPosition(null); selectSort("status"); selectOpenOnly(false); setLocationMessage(""); }}>清除定位</button></>}</p>}
        </div>}
        {!recommendOpen && (locating || position) && <p className="location-privacy">位置仅用于本页计算，不保存到后台。</p>}
      </section>}

      <section id="view-panel" role="tabpanel" aria-labelledby={`view-tab-${activeView}`} className={`results${notesOpen ? " wheel-view" : ""}`}>
        {recommendOpen && <div className="recommendation-destination" role="group" aria-label="选择就餐方式"><button type="button" aria-pressed={!outsideDining} onClick={() => setOutsideDining(false)}>吃食堂</button><button type="button" aria-pressed={outsideDining} onClick={() => { setOutsideDining(true); setOutsideHasOpened(true); }}>吃外面的</button></div>}
        <FoodRecommendationPanel active={recommendOpen && !outsideDining} dishes={recommendationDishes} campus={campus} loading={catalogState === "loading" || catalogState === "idle"} error={catalogState === "error"} onRetry={() => setCatalogRetry(value => value+1)} onMap={showOnMap} onAllCampuses={() => selectCampus("all")} />
        {outsideHasOpened && <OutsideFoodPanel active={recommendOpen && outsideDining} />}
        <section id="dining-map-section" className="dining-map-section" hidden={notesOpen || (recommendOpen && (outsideDining || !focusedPlace))}>
            <h2><button className="map-toggle" type="button" aria-expanded={mapOpen} aria-controls="dining-map-panel" onPointerEnter={warmMapResources} onFocus={warmMapResources} onClick={() => { setMapHasOpened(true); setMapOpen((current) => !current); }}><span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 5 9 3l6 2 6-2v16l-6 2-6-2-6 2V5Z M9 3v16 M15 5v16" /></svg>食堂地图</span><small>{mapOpen ? "收起地图" : "展开地图"}</small></button></h2>
            {mapOpen && focusedPlace && <div className="map-focus-bar"><span>仅显示：{focusedPlace.hall}{focusedPlace.outlet ? ` · ${focusedPlace.outlet}` : ""}</span>{!recommendOpen && <button type="button" onClick={() => setMapFocus(null)}>显示全部结果地点</button>}</div>}
            <div id="dining-map-panel" className="motion-enter" hidden={!mapOpen}>{(mapOpen || mapHasOpened) && <DiningMap active={mapOpen && !notesOpen && (!recommendOpen || (!outsideDining && !!focusedPlace))} points={mapPoints} campus={campus} position={position} viewportKey={`${deferredQuery}|${visitorMode}|${sortMode}|${nearbyOpenOnly}`} focusKey={focusedPlace && mapFocus ? `${mapFocus.placeId}:${mapFocus.request}` : undefined} onLocate={() => { void locate(false); }} locating={locating} onSelectHall={(hall) => { if (recommendOpen) selectView("all"); selectQuery(hall); requestAnimationFrame(() => scrollToElement(document.getElementById("dining-results"))); }} />}</div>
        </section>
        {!notesOpen && !recommendOpen && (!hasQuery || /勺园|艺园/.test(query)) && date >= NOTICE_DATE && (campus === "all" || campus === "燕园校区") && <aside className="service-update">
          <div><strong>用餐调整</strong><p>{date >= AUTUMN_TERM_START ? "勺园食堂停业改造中，" : "勺园食堂将于 2026 年 9 月 7 日起停业改造，"}部分服务由艺园食堂一层承接。 <a href="https://cyzx.pku.edu.cn/tzgg/9c8ea2435e134d4bad0a5f0f1b62eb8f.htm" target="_blank" rel="noreferrer">查看通知</a></p></div>
        </aside>}

        <FoodNotesPanel open={notesOpen} date={date} time={time} dayOfWeek={dayOfWeek} />

        {!notesOpen && !recommendOpen && <div id="dining-results">
          {hasQuery && catalogState === "error" && <p className="catalog-error" role="status">{dishCatalog?.records.length ? "部分菜品还没加载完成，已显示的结果可以继续查看。" : "菜品暂时无法加载，食堂仍可查询。"}<button type="button" onClick={() => setCatalogRetry((value) => value + 1)}>重试</button></p>}
          {hasQuery && dishResults.length > 0 && <DishResults key={`${deferredQuery}:${campus}:${visitorMode}:${sortMode}:${nearbyOpenOnly}`} items={dishResults} onMap={showOnMap} />}
          {!results.length ? (!dishResults.length && (!hasQuery || catalogState === "ready") && <div className="empty-state"><p>{sortMode === "distance" && nearbyOpenOnly ? "此时没有符合条件且正在开餐的结果。" : hasQuery ? "没有找到匹配的菜品或食堂，换个关键词试试。" : "当前筛选下没有食堂。"}</p><button type="button" className="ghost-button" onClick={clearFilters}>清除筛选</button></div>) : sortMode === "distance" && position ? <ResultSection title="离我最近" kind="nearby" items={results} visitorMode={visitorMode} onMap={showOnMap} flat /> : <>
            {groups.open.length > 0 && <ResultSection title={visitorMode ? "此时可供游客就餐" : "正在开餐"} kind="open" items={groups.open} visitorMode={visitorMode} onMap={showOnMap} />}
            {groups.later.length > 0 && <ResultSection title={visitorMode ? "稍后对游客开放" : "稍后开餐"} kind="later" items={groups.later} visitorMode={visitorMode} onMap={showOnMap} />}
            {groups.unavailable.length > 0 && <ResultSection title={visitorMode ? "此时暂不可用" : "暂不可用"} kind="unavailable" items={groups.unavailable} compact visitorMode={visitorMode} onMap={showOnMap} />}
          </>}
        </div>}
      </section>
      <footer>Lynn 丨 w.n.j@stu.pku.edu.cn</footer>
      <WheelDialog open={wheelTimeOpen} title="选择开餐时间" focusKey="wheel-time" busy={false} onClose={() => setWheelTimeOpen(false)}>
        <div className="date-panel">{queryFields}</div>
        <button type="button" className="save-food wheel-time-done" onClick={() => setWheelTimeOpen(false)}>完成</button>
      </WheelDialog>
    </main>
  );
}

function ViewIcon({ view }: { view: GuideView }) {
  const common = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true, className: "view-icon" };
  if (view === "recommend") return <svg {...common}><path d="M12 3.5 13.8 8l4.7.4-3.6 3 1.1 4.6L12 13.6 7.9 16l1.1-4.6-3.6-3 4.7-.4L12 3.5Z" /><path d="M5 20h14" /></svg>;
  if (view === "wheel") return <svg {...common}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6 6 18" opacity=".55" /><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" /></svg>;
  return <svg {...common}><path d="M4 12h16a8 8 0 0 1-16 0Z" /><path d="M9 20h6M8.5 8.5c-1-1 0-2 0-3M12 8.5c-1-1 0-2 0-3M15.5 8.5c-1-1 0-2 0-3" /></svg>;
}

function DishResults({ items, onMap }: { items: DishResult[]; onMap: (item: SearchableOutlet) => void }) {
  const [visibleCount, setVisibleCount] = useState(24);
  return <section className="dish-results" aria-labelledby="dish-results-heading">
    <h2 id="dish-results-heading">菜品结果</h2>
    <div className="cards dish-list">{items.slice(0, visibleCount).map((dish) => {
      const status = dishAvailabilityLabel(dish.availability);
      const place = dishPlaceLabel(dish);
      return <article className="dish-result" key={dish.id} data-dish-id={dish.id}>
        <h3>{dish.name}</h3>
        <div className="dish-place-row">{findDiningPlace(dish) ? <button type="button" className="dish-place-link" aria-label={`在地图上查看${place}`} aria-controls="dining-map-panel" onClick={() => onMap(dish)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg><span>{place}</span></button> : <span>{place}</span>}</div>
        <p className="dish-campus">{dish.campus}{dish.distanceMeters !== undefined && <span>{formatDistance(dish.distanceMeters)}</span>}</p>
        {(dish.meals.length > 0 || status) && <div className="dish-meta">{dish.meals.length > 0 && <span>{dish.meals.join("、")}</span>}{status && <span className={`dish-status${dish.availability?.state === "open" ? " is-open" : ""}`}>{status}</span>}</div>}
      </article>;
    })}</div>
    {items.length > visibleCount && <button type="button" className="dish-more" onClick={() => setVisibleCount((count) => count + 24)}>显示更多菜品（还有 {items.length - visibleCount} 条）</button>}
  </section>;
}

function DiningBowlIcon({ expanded }: { expanded: boolean }) {
  return <svg className={`bowl-icon ${expanded ? "is-full" : "is-empty"}`} viewBox="0 0 64 64" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <g className="bowl-steam">
      <path d="M21 17 C16 13 26 11 21 7" />
      <path d="M32 14 C27 10 37 8 32 4" />
      <path d="M43 17 C38 13 48 11 43 7" />
    </g>
    <path className="bowl-back-rim" d="M8 34 C20 30 44 30 56 34" />
    <g className="bowl-rice">
      <path d="M10 34 C11 30 14 28 18 28 C18 24 23 22 27 23 C30 19 35 20 38 23 C43 22 47 25 47 29 C51 29 53 31 54 34" />
      <path d="M19 31 l2 -2 M27 28 l1 -2 M35 29 l2 -1 M42 32 l1 -2" />
    </g>
    <path className="bowl-front-rim" d="M8 34 C20 38 44 38 56 34" />
    <path d="M8 34 C10 47 18 54 27 55 H37 C46 54 54 47 56 34 M27 55 L26 59 H38 L37 55" />
  </svg>;
}

function ResultSection({ title, kind, items, empty, compact = false, visitorMode = false, flat = false, onMap }: { title: string; kind: string; items: Result[]; empty?: string; compact?: boolean; visitorMode?: boolean; flat?: boolean; onMap?: (item: Result) => void }) {
  // 暂不可用的食堂默认收起：此刻去不了的地方不该占据屏幕，需要时点一下再看。
  const [expanded, setExpanded] = useState(!compact);
  const campusGroups: { campus: Campus | null; items: Result[] }[] = flat ? [{ campus: null, items }] : CAMPUS_ORDER.map((campus) => ({ campus, items: items.filter((item) => campusOf(item) === campus) })).filter((group) => group.items.length > 0);
  return <section className={`result-group ${compact ? "compact-group" : ""}${expanded ? "" : " is-collapsed"}`}>
    <h2 className="section-heading">
      <button className="section-toggle" type="button" id={`result-toggle-${kind}`} aria-expanded={expanded} aria-controls={`result-content-${kind}`} aria-label={`${expanded ? "收起" : "展开"}${title}列表，共 ${items.length} 个`} onClick={() => setExpanded((value) => !value)}>
        <span className="section-toggle-title"><DiningBowlIcon expanded={expanded} /><span>{title}</span></span>
        <span className="section-toggle-meta"><span className="section-count">共 {items.length} 个</span><span className="section-toggle-label">{expanded ? "收起" : "展开"}</span></span>
      </button>
    </h2>
    <div className="result-content motion-enter" id={`result-content-${kind}`} hidden={!expanded}>
    {items.length === 0 ? <div className="empty-state">{empty}</div> : <div className="campus-groups">
      {campusGroups.map((group) => <CampusResultGroup key={group.campus ?? "nearest"} campus={group.campus} items={group.items} kind={kind} title={title} showCount={campusGroups.length > 1} visitorMode={visitorMode} onMap={onMap} />)}
    </div>}
    </div>
  </section>;
}

function CampusResultGroup({ campus, items, kind, title, showCount, visitorMode, onMap }: { campus: Campus | null; items: Result[]; kind: string; title: string; showCount: boolean; visitorMode: boolean; onMap?: (item: Result) => void }) {
  const [expanded, setExpanded] = useState(true);
  const contentId = `campus-results-${kind}-${campus ? CAMPUS_ORDER.indexOf(campus) : "all"}`;
  return <section className="campus-group" aria-label={campus ?? "按距离排序的食堂"}>
    {campus && <div className="campus-heading"><div><h3>{campus}</h3>{campus === "学院路校区" && <small>北京大学医学部</small>}</div><div className="campus-heading-actions">{showCount && <p>{items.length} 个</p>}<button type="button" className="campus-collapse" aria-expanded={expanded} aria-controls={contentId} aria-label={`${expanded ? "收起" : "展开"}${campus}的${title}列表`} onClick={() => setExpanded((current) => !current)}>{expanded ? "收起" : "展开"}<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg></button></div></div>}
    <div id={contentId} className="cards motion-enter" hidden={!!campus && !expanded}>{items.map((item) => <DiningHallCard key={`${campusOf(item)}-${item.hall}-${item.outlet ?? "main"}`} item={item} visitorMode={visitorMode} showState={kind === "unavailable" || kind === "nearby"} onMap={onMap} />)}</div>
  </section>;
}

function DiningHallCard({ item, visitorMode, showState, onMap }: { item: Result; visitorMode: boolean; showState: boolean; onMap?: (item: Result) => void }) {
  const titleOutlet = titleOutletFor(item, visitorMode);
  const sources = item.sources?.filter((source) => source.label !== "餐厅官方介绍") ?? [];
  // 时间表里已经用金色标出下一餐时，就不再重复写一行“17:00 开始晚餐”。
  const nextInSchedule = !!item.next && (item.scheduleLabel || scheduleText(item.periods)).includes(`${item.next.start}—${item.next.end}`);
  return <article className={`hall-card state-${item.state}`}>
        <div className="card-copy">
          <div className="hall-card-heading"><h3><span className="hall-name">{item.hall}</span>{titleOutlet && <small>{titleOutlet}</small>}{item.visitor && <em className={`visitor-mark ${item.visitorRule === "dinner-weekend" ? "limited" : ""}`}>{item.visitorRule === "dinner-weekend" ? "游客限时" : "校外游客"}</em>}</h3>{onMap && findDiningPlace(item) && <button type="button" className="hall-map-link" aria-label={`在地图上查看${item.hall}${titleOutlet ? ` · ${titleOutlet}` : ""}`} aria-controls="dining-map-panel" onClick={() => onMap(item)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.5" /></svg></button>}</div>
          {item.distanceMeters !== undefined && <p className="distance-meta">{formatDistance(item.distanceMeters)}<span>{campusOf(item)}</span></p>}
          {locationAddsDetail(item) && <p className="location">位置：{item.location}</p>}
          {(item.scheduleLabel || item.periods.length > 0) && <p className="schedule">{(item.scheduleLabel || scheduleText(item.periods)).split(" · ").map((period, index) => {
            const timed = period.match(/^(.*?)\s*(\d{2}:\d{2}—\d{2}:\d{2})$/);
            const highlighted = timed && item.next && (item.state === "open" || item.state === "later") && timed[2] === `${item.next.start}—${item.next.end}`;
            return timed ? <span className={`schedule-period${highlighted ? item.state === "open" ? " is-current" : " is-next" : ""}`} key={index}><span className="meal-label">{timed[1]}</span>{" "}<span className="meal-hours">{timed[2]}</span>{" "}</span> : <span className="schedule-context" key={index}>{period}{" "}</span>;
          })}</p>}
          {item.state === "later" && item.next && !nextInSchedule && <div className="next-time">{item.next.start} 开始{item.next.label}</div>}
          {item.state === "renovation" && <div className="next-time">{item.renovationText}</div>}
          {item.state === "upcoming" && <div className="next-time">{formatISODate(item.openingFrom)} {item.periods[0]?.start ?? ""} 起营业</div>}
          {item.visitorNote && item.state !== "renovation" && (item.visitorRule === "dinner-weekend" || (visitorMode && item.visitorPrimary)) && <div className="visitor-note">{item.visitorNote}</div>}
          {item.note && <div className="inline-note">{item.note}</div>}
          {sources.length > 0 && <div className="source-links">{sources.map((source) => <a className="source-link" href={source.url} target="_blank" rel="noreferrer" key={source.url}>{source.label}</a>)}</div>}
        </div>
        {showState && stateLabels[item.state] && <span className="open-badge">{stateLabels[item.state]}</span>}
      </article>;
}

function FoodNotesPanel({ open, date, time, dayOfWeek }: { open: boolean; date: string; time: string; dayOfWeek: number }) {
  const [notes, setNotes] = useState<FoodNote[]>([]);
  const [wheelPanel, setWheelPanel] = useState<"contents" | "editor" | "owner" | "result" | null>(null);
  const [wheel, setWheel] = useState<FoodWheel | null>(null);
  const [syncState, setSyncState] = useState<"loading" | "locked" | "connecting" | "ready">("loading");
  const [entryMode, setEntryMode] = useState<"view" | "create">("view");
  const [createStep, setCreateStep] = useState<"details" | "codes">("details");
  const [syncCodeInput, setSyncCodeInput] = useState("");
  const [activeSyncCode, setActiveSyncCode] = useState("");
  const [activeOwnerCode, setActiveOwnerCode] = useState("");
  const [ownerCodeInput, setOwnerCodeInput] = useState("");
  const [ownerCodeConfirmation, setOwnerCodeConfirmation] = useState("");
  const [ownerNameInput, setOwnerNameInput] = useState("");
  const [wheelTitleInput, setWheelTitleInput] = useState("我的美食转盘");
  const [guestName, setGuestName] = useState("");
  const [syncError, setSyncError] = useState("");
  const [legacyCount, setLegacyCount] = useState(0);
  const [hall, setHall] = useState("");
  const [floor, setFloor] = useState("");
  const [dish, setDish] = useState("");
  const [price, setPrice] = useState("");
  const [remark, setRemark] = useState("");
  const [message, setMessage] = useState("");
  const [feedbackArea, setFeedbackArea] = useState<"access" | "editor" | "owner" | "list">("access");
  const [pendingDelete, setPendingDelete] = useState("");
  const [switchingWheel, setSwitchingWheel] = useState(false);
  const [pendingAction, setPendingAction] = useState<{ label: string; run: () => void; area: string } | null>(null);
  const [guestEditsDraft, setGuestEditsDraft] = useState(false);
  const settingsDirty = useRef(false);
  const initialized = useRef(false);
  const requestGeneration = useRef(0);
  const actionBusy = useRef(false);
  const pendingChoice = useRef<FoodNote | null>(null);
  const draftNoteId = useRef<string | null>(null);
  const savedDrafts = useRef(new Map<string, { hall: string; floor: string; dish: string; price: string; remark: string; editingNoteId: string; draftId: string | null }>());
  const [working, setWorking] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [choice, setChoice] = useState<FoodNote | null>(null);
  const [editingNoteId, setEditingNoteId] = useState("");
  const spinTimer = useRef<number | null>(null);
  const notesFormRef = useRef<HTMLFormElement | null>(null);
  const floorOptions = FLOOR_OPTIONS[hall] ?? [];
  const choiceAvailability = choice ? availabilityForNote(choice, date, time, dayOfWeek) : null;
  const editedNote = notes.find((note) => note.id === editingNoteId);
  const noteDirty = editedNote ? hall !== editedNote.hall || floor !== editedNote.floor || dish !== editedNote.dish || price !== String(editedNote.price ?? "") || remark !== editedNote.remark : !!(hall || dish || price || remark);
  const cancelSpin = useCallback(() => {
    if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    spinTimer.current = null;
    pendingChoice.current = null;
    setSpinning(false);
  }, []);
  const finishSpin = useCallback(() => {
    if (spinTimer.current !== null) window.clearTimeout(spinTimer.current);
    spinTimer.current = null;
    if (pendingChoice.current) setChoice(pendingChoice.current);
    pendingChoice.current = null;
    setSpinning(false);
  }, []);
  const beginAction = (area: typeof feedbackArea) => {
    if (actionBusy.current) return null;
    actionBusy.current = true;
    setWorking(true);
    setFeedbackArea(area);
    return ++requestGeneration.current;
  };
  const finishAction = (generation: number) => {
    if (generation !== requestGeneration.current) return;
    actionBusy.current = false;
    setWorking(false);
  };
  const confirmDiscard = (label: string, run: () => void, area = "editor") => {
    if (noteDirty) setPendingAction({ label, run, area });
    else run();
  };
  const discardPrompt = (area: string) => pendingAction?.area === area ? <div className="notes-draft-confirm inline-confirm" role="alert"><span>还有未保存的修改。</span><button type="button" className="ghost-button" onClick={() => setPendingAction(null)}>继续编辑</button><button type="button" className="danger-button" onClick={() => { const action = pendingAction.run; setPendingAction(null); action(); }}>{pendingAction.label}</button></div> : null;
  useEffect(() => {
    const hasOtherDrafts = () => [...savedDrafts.current.keys()].some((code) => code !== activeSyncCode);
    if (!noteDirty && !settingsDirty.current && !hasOtherDrafts()) return;
    const warn = (event: BeforeUnloadEvent) => { if (!noteDirty && !settingsDirty.current && !hasOtherDrafts()) return; event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [noteDirty, guestEditsDraft, wheelTitleInput, ownerNameInput, activeSyncCode]);

  const applyPayload = useCallback((payload: FoodWheelPayload) => {
    cancelSpin();
    setWheel(payload.wheel);
    setNotes(payload.notes);
    setChoice((current) => current ? payload.notes.find((note) => note.id === current.id) ?? null : null);
    if (!settingsDirty.current) {
      setWheelTitleInput(payload.wheel.title);
      setOwnerNameInput(payload.wheel.ownerName);
      setGuestEditsDraft(payload.wheel.allowGuestEdits);
    }
  }, [cancelSpin]);

  const connectWithCode = useCallback(async (candidateCode: string) => {
    const normalizedCode = candidateCode.trim();
    if (normalizedCode.length < 6) {
      setSyncError("同步码至少需要 6 个字符。");
      return;
    }

    setSyncState("connecting");
    setSyncError("");
    setSyncCodeInput(normalizedCode);
    const generation = ++requestGeneration.current;
    try {
      const payload = await requestFoodWheel(normalizedCode);
      if (generation !== requestGeneration.current) return;
      window.localStorage.setItem(FOOD_NOTES_SYNC_CODE_KEY, normalizedCode);
      settingsDirty.current = false;
      applyPayload(payload);
      setActiveSyncCode(normalizedCode);
      setWheelPanel(null);
      setActiveOwnerCode("");
      setSyncCodeInput("");
      setSyncState("ready");
      setSwitchingWheel(false);
      setChoice(null);
      setPendingDelete("");
      const draft = savedDrafts.current.get(normalizedCode);
      draftNoteId.current = draft?.draftId ?? null;
      setHall(draft?.hall ?? ""); setFloor(draft?.floor ?? ""); setDish(draft?.dish ?? ""); setPrice(draft?.price ?? ""); setRemark(draft?.remark ?? ""); setEditingNoteId(draft?.editingNoteId ?? "");
      setFeedbackArea("access");
      setMessage(payload.wheel.ownerSetupRequired ? "请在「主人模式」中设置新的主人码。" : "");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      if (error instanceof FoodNotesApiError && [401, 404].includes(error.status) && window.localStorage.getItem(FOOD_NOTES_SYNC_CODE_KEY) === normalizedCode) {
        window.localStorage.removeItem(FOOD_NOTES_SYNC_CODE_KEY);
      }
      setSyncState("locked");
      setSyncError(error instanceof Error ? error.message : "暂时无法连接转盘同步服务。");
    }
  }, [applyPayload]);

  useEffect(() => {
    if (!open || initialized.current) return;
    const timer = window.setTimeout(() => {
      initialized.current = true;
      const legacyNotes = readLegacyFoodNotes();
      const savedSyncCode = window.localStorage.getItem(FOOD_NOTES_SYNC_CODE_KEY) || "";
      const savedGuestName = window.localStorage.getItem(FOOD_NOTES_GUEST_NAME_KEY) || "";
      setLegacyCount(legacyNotes.length);
      setGuestName(savedGuestName);
      if (savedSyncCode) {
        void connectWithCode(savedSyncCode);
      } else {
        setSyncState("locked");
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [connectWithCode, open]);

  useEffect(() => () => { requestGeneration.current++; if (spinTimer.current !== null) window.clearTimeout(spinTimer.current); }, []);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => { if (media.matches) finishSpin(); };
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [finishSpin]);

  const wheelBackground = useMemo(() => {
    if (!notes.length) return "#e9ded4";
    const step = 360 / notes.length;
    return `conic-gradient(from ${WHEEL_START_ANGLE}deg, ${notes.map((_, index) => `${WHEEL_COLORS[index % WHEEL_COLORS.length]} ${index * step}deg ${(index + 1) * step}deg`).join(", ")})`;
  }, [notes]);

  const resetEditor = () => {
    draftNoteId.current = null;
    setHall("");
    setFloor("");
    setDish("");
    setPrice("");
    setRemark("");
    setEditingNoteId("");
  };
  const cancelEditing = () => { resetEditor(); setWheelPanel("contents"); setMessage(""); };

  const importLegacyNotes = async (syncCode: string, ownerCode: string, payload: FoodWheelPayload) => {
    const legacyNotes = readLegacyFoodNotes();
    if (!legacyNotes.length) return payload;
    const serverIds = new Set(payload.notes.map((note) => note.id));
    const notesToImport = legacyNotes.filter((note) => !serverIds.has(note.id));
    let latestPayload = payload;
    if (notesToImport.length) {
      latestPayload = await requestFoodWheel(syncCode, ownerCode, {
        method: "POST",
        body: JSON.stringify({ notes: notesToImport }),
      });
    }
    window.localStorage.removeItem(FOOD_NOTES_KEY);
    setLegacyCount(0);
    return latestPayload;
  };

  const saveNote = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedbackArea("editor");
    const numericPrice = price.trim() === "" ? null : Number(price);
    if (!hall || !dish.trim()) {
      setMessage("请选择食堂，并填写菜名。");
      return;
    }
    if (numericPrice !== null && (!Number.isFinite(numericPrice) || numericPrice < 0 || numericPrice > 9999)) {
      setMessage("价格请填写 0—9999 元，或留空。");
      return;
    }
    if (!wheel?.canEdit) {
      setMessage("当前没有编辑权限，请输入主人码后再添加。");
      return;
    }
    if (!wheel.isOwner && !guestName.trim()) {
      setMessage("请先填写本次编辑使用的署名。");
      return;
    }

    const existingNote = notes.find((note) => note.id === editingNoteId);
    const timestamp = new Date().toISOString();
    const newNote: FoodNote = {
      id: existingNote?.id || (draftNoteId.current ??= globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`),
      hall,
      floor,
      dish: dish.trim(),
      price: numericPrice,
      remark: remark.trim(),
      author: wheel.isOwner ? wheel.ownerName : guestName.trim(),
      createdAt: existingNote?.createdAt || timestamp,
      updatedAt: timestamp,
    };
    const generation = beginAction("editor");
    if (generation === null) return;
    setMessage("保存中……");
    try {
      const payload = await requestFoodWheel(activeSyncCode, activeOwnerCode, {
        method: "POST",
        body: JSON.stringify({ note: newNote, author: guestName.trim() }),
      });
      if (generation !== requestGeneration.current) return;
      if (!wheel.isOwner) window.localStorage.setItem(FOOD_NOTES_GUEST_NAME_KEY, guestName.trim());
      applyPayload(payload);
      resetEditor();
      savedDrafts.current.delete(activeSyncCode);
      setMessage(editingNoteId ? "修改已保存。" : "已保存。");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(error instanceof Error ? error.message : "保存失败，请稍后再试。");
    } finally {
      finishAction(generation);
    }
  };

  const deleteNote = async (note: FoodNote) => {
    const generation = beginAction("list");
    if (generation === null) return;
    setMessage("删除中……");
    try {
      const payload = await requestFoodWheel(activeSyncCode, activeOwnerCode, { method: "DELETE" }, `/api/food-notes/${encodeURIComponent(note.id)}`);
      if (generation !== requestGeneration.current) return;
      applyPayload(payload);
      setPendingDelete("");
      if (choice?.id === note.id) setChoice(null);
      if (editingNoteId === note.id) resetEditor();
      setMessage("已删除。");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(error instanceof Error ? error.message : "删除失败，请稍后再试。");
    } finally {
      finishAction(generation);
    }
  };

  const submitSyncCode = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (syncCodeInput.trim().length >= 6) releasePasswordFocus();
    void connectWithCode(syncCodeInput);
  };

  const continueCreate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const title = String(formData.get("wheelTitle") || "").trim();
    const ownerName = String(formData.get("ownerName") || "").trim();
    if (!title) {
      setSyncError("请填写转盘名称。");
      return;
    }
    if (!ownerName) {
      setSyncError("请填写主人署名。");
      return;
    }
    setWheelTitleInput(title);
    setOwnerNameInput(ownerName);
    setSyncError("");
    setCreateStep("codes");
  };

  const createNewWheel = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const formData = new FormData(form);
    const fieldValue = (name: string) => {
      const value = formData.get(name);
      return typeof value === "string" ? value.trim() : "";
    };
    const focusField = (name: string) => {
      const field = form.elements.namedItem(name);
      if (field instanceof HTMLElement) field.focus();
    };
    const title = wheelTitleInput.trim();
    const ownerName = ownerNameInput.trim();
    const normalizedSyncCode = fieldValue("syncCode");
    const normalizedOwnerCode = fieldValue("ownerCode");
    const ownerCodeConfirmationValue = fieldValue("ownerCodeConfirmation");
    if (!title || !ownerName) {
      setCreateStep("details");
      setSyncError("请先填写转盘名称和主人署名。");
      return;
    }
    if (normalizedSyncCode.length < 8) {
      setSyncError(`同步码至少需要 8 个字符，目前是 ${normalizedSyncCode.length} 个。`);
      focusField("syncCode");
      return;
    }
    if (normalizedOwnerCode.length < 8) {
      setSyncError(`主人码至少需要 8 个字符，目前是 ${normalizedOwnerCode.length} 个。`);
      focusField("ownerCode");
      return;
    }
    if (normalizedOwnerCode !== ownerCodeConfirmationValue) {
      setSyncError("两次输入的主人码不同。");
      focusField("ownerCodeConfirmation");
      return;
    }
    if (normalizedOwnerCode === normalizedSyncCode) {
      setSyncError("主人码不能和同步码相同。");
      return;
    }

    releasePasswordFocus();
    setSyncState("connecting");
    setSyncError("");
    const generation = ++requestGeneration.current;
    try {
      let payload = await createFoodWheel({
        syncCode: normalizedSyncCode,
        ownerCode: normalizedOwnerCode,
        title,
        ownerName,
      });
      if (generation !== requestGeneration.current) return;
      payload = await importLegacyNotes(normalizedSyncCode, normalizedOwnerCode, payload);
      if (generation !== requestGeneration.current) return;
      window.localStorage.setItem(FOOD_NOTES_SYNC_CODE_KEY, normalizedSyncCode);
      settingsDirty.current = false;
      applyPayload(payload);
      resetEditor();
      setChoice(null);
      setSwitchingWheel(false);
      setActiveSyncCode(normalizedSyncCode);
      setWheelPanel(null);
      setActiveOwnerCode(normalizedOwnerCode);
      setSyncCodeInput("");
      setOwnerCodeInput("");
      setOwnerCodeConfirmation("");
      setCreateStep("details");
      setSyncState("ready");
      setFeedbackArea("access");
      setMessage("转盘已创建，可以添加菜品了。");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setSyncState("locked");
      setSyncError(error instanceof Error ? error.message : "创建转盘失败，请稍后再试。");
    }
  };

  const unlockOwner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedbackArea("owner");
    const normalizedOwnerCode = ownerCodeInput.trim();
    if (normalizedOwnerCode.length < 8) {
      setMessage("主人码至少需要 8 个字符。");
      return;
    }
    releasePasswordFocus();
    const generation = beginAction("owner");
    if (generation === null) return;
    setMessage("正在验证主人码……");
    try {
      let payload = await requestFoodWheel(activeSyncCode, normalizedOwnerCode);
      if (generation !== requestGeneration.current) return;
      payload = await importLegacyNotes(activeSyncCode, normalizedOwnerCode, payload);
      if (generation !== requestGeneration.current) return;
      applyPayload(payload);
      setActiveOwnerCode(normalizedOwnerCode);
      setOwnerCodeInput("");
      if (wheelPanel === "editor") setFeedbackArea("editor");
      setMessage("主人模式已开启。");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(error instanceof Error ? error.message : "主人码验证失败。");
    } finally {
      finishAction(generation);
    }
  };

  const claimLegacyOwner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedbackArea("owner");
    const normalizedOwnerCode = ownerCodeInput.trim();
    if (!ownerNameInput.trim() || normalizedOwnerCode.length < 8) {
      setMessage("请填写主人署名，并设置至少 8 个字符的主人码。");
      return;
    }
    if (normalizedOwnerCode !== ownerCodeConfirmation.trim()) {
      setMessage("两次输入的主人码不同。");
      return;
    }
    if (normalizedOwnerCode === activeSyncCode) {
      setMessage("主人码不能和同步码相同。");
      return;
    }
    releasePasswordFocus();
    const generation = beginAction("owner");
    if (generation === null) return;
    setMessage("正在设置主人身份……");
    try {
      let payload = await requestFoodWheel(activeSyncCode, "", {
        method: "POST",
        body: JSON.stringify({ ownerCode: normalizedOwnerCode, ownerName: ownerNameInput.trim() }),
      }, "/api/food-wheel/owner");
      if (generation !== requestGeneration.current) return;
      payload = await importLegacyNotes(activeSyncCode, normalizedOwnerCode, payload);
      if (generation !== requestGeneration.current) return;
      applyPayload(payload);
      setActiveOwnerCode(normalizedOwnerCode);
      setOwnerCodeInput("");
      setOwnerCodeConfirmation("");
      if (wheelPanel === "editor") setFeedbackArea("editor");
      setMessage("主人码已经设置。以后输入它，就能编辑这个转盘。");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(error instanceof Error ? error.message : "主人码设置失败。");
    } finally {
      finishAction(generation);
    }
  };

  const saveWheelSettings = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedbackArea("owner");
    if (!wheel) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const title = String(formData.get("wheelTitle") || "").trim();
    const ownerName = String(formData.get("ownerName") || "").trim();
    if (!title || !ownerName) {
      setMessage("请填写转盘名称和主人署名。");
      const field = form.elements.namedItem(!title ? "wheelTitle" : "ownerName");
      if (field instanceof HTMLElement) field.focus();
      return;
    }
    const generation = beginAction("owner");
    if (generation === null) return;
    setMessage("正在保存转盘设置……");
    try {
      const payload = await requestFoodWheel(activeSyncCode, activeOwnerCode, {
        method: "PATCH",
        body: JSON.stringify({
          title,
          ownerName,
          allowGuestEdits: guestEditsDraft,
        }),
      }, "/api/food-wheel");
      if (generation !== requestGeneration.current) return;
      settingsDirty.current = false;
      applyPayload(payload);
      setMessage("转盘设置已保存。");
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      setMessage(error instanceof Error ? error.message : "设置保存失败。");
    } finally {
      finishAction(generation);
    }
  };

  const updateGuestEditing = (event: React.ChangeEvent<HTMLInputElement>) => {
    const allowGuestEdits = event.currentTarget.checked;
    settingsDirty.current = true;
    setGuestEditsDraft(allowGuestEdits);
  };

  const lockOwnerMode = async () => {
    const generation = beginAction("owner");
    if (generation === null) return;
    settingsDirty.current = false;
    setActiveOwnerCode("");
    setOwnerCodeInput("");
    setWheel((current) => current ? { ...current, isOwner: false, canEdit: current.allowGuestEdits && !current.ownerSetupRequired } : current);
    setMessage("已退出主人模式。");
    try {
      const payload = await requestFoodWheel(activeSyncCode);
      if (generation !== requestGeneration.current) return;
      applyPayload(payload);
      setMessage("已退出主人模式。");
    } catch {
      if (generation !== requestGeneration.current) return;
      setMessage("已退出主人模式，暂时无法刷新内容。");
    } finally {
      finishAction(generation);
    }
  };

  const editNote = (note: FoodNote) => {
    setWheelPanel("editor");
    setEditingNoteId(note.id);
    setHall(note.hall);
    setFloor(note.floor);
    setDish(note.dish);
    setPrice(String(note.price ?? ""));
    setRemark(note.remark);
    setFeedbackArea("editor");
    setMessage("");
    requestAnimationFrame(() => { scrollToElement(notesFormRef.current, "center"); notesFormRef.current?.querySelector<HTMLInputElement>('input[aria-label="菜名"]')?.focus({ preventScroll: true }); });
  };

  const disconnectDevice = () => {
    if (actionBusy.current) return;
    releasePasswordFocus();
    requestGeneration.current++;
    cancelSpin();
    if (noteDirty) savedDrafts.current.set(activeSyncCode, { hall, floor, dish, price, remark, editingNoteId, draftId: draftNoteId.current });
    else savedDrafts.current.delete(activeSyncCode);
    setSwitchingWheel(true);
    setWheelPanel(null);
    setEntryMode("view");
    setOwnerCodeInput("");
    setOwnerCodeConfirmation("");
    setWheelTitleInput("我的美食转盘");
    setCreateStep("details");
    setMessage("");
    setSyncError("");
    setSyncState("locked");
    settingsDirty.current = false;
  };

  const cancelSwitch = () => {
    requestGeneration.current++;
    setSwitchingWheel(false);
    setSyncState(wheel ? "ready" : "locked");
    setSyncError("");
  };

  const refreshNotes = async () => {
    const generation = beginAction("list");
    if (generation === null) return;
    setMessage("刷新中……");
    try {
      const payload = await requestFoodWheel(activeSyncCode, activeOwnerCode);
      if (generation !== requestGeneration.current) return;
      applyPayload(payload); setMessage("已更新。");
    } catch { if (generation === requestGeneration.current) setMessage("暂时无法刷新，请重试。"); }
    finally { finishAction(generation); }
  };

  const spin = () => {
    if (spinning) { finishSpin(); return; }
    if (!notes.length) return;
    const index = Math.floor(Math.random() * notes.length);
    const picked = notes[index];
    pendingChoice.current = picked;
    setRotation((current) => wheelLandingRotation(current, notes.length, index));
    if (prefersReducedMotion()) { finishSpin(); return; }
    setSpinning(true);
    spinTimer.current = window.setTimeout(finishSpin, WHEEL_SPIN_DURATION + 30);
  };

  const closeWheelPanel = () => {
    if (actionBusy.current) return;
    const close = () => {
      releasePasswordFocus();
      if (wheelPanel === "editor") resetEditor();
      if (settingsDirty.current && wheel) {
        settingsDirty.current = false;
        setWheelTitleInput(wheel.title);
        setOwnerNameInput(wheel.ownerName);
        setGuestEditsDraft(wheel.allowGuestEdits);
      }
      setOwnerCodeInput("");
      setOwnerCodeConfirmation("");
      setPendingDelete("");
      setPendingAction(null);
      setWheelPanel(null);
    };
    if ((wheelPanel === "editor" && noteDirty) || settingsDirty.current) {
      setPendingAction({ label: "放弃修改并关闭", run: close, area: "dialog" });
    } else close();
  };
  const openWheelPanel = (panel: "contents" | "editor" | "owner" | "result") => {
    setPendingAction(null);
    setMessage("");
    setWheelPanel(panel);
  };
  const wheelPanelTitle = wheelPanel === "contents" ? "转盘内容" : wheelPanel === "result" ? "抽选结果" : wheelPanel === "editor" ? editingNoteId ? "编辑菜品" : "添加菜品" : "主人模式";

  return <section id="food-notes" className="food-notes" data-ready={syncState === "ready"} hidden={!open} aria-labelledby="food-notes-title">
    <div className="notes-head">
      <div>
        <h2 id="food-notes-title">{syncState === "ready" ? wheel?.title || "已打开的转盘" : "我的美食转盘"}</h2>
        {syncState !== "ready" && entryMode === "view" && <p>输入同步码查看对应转盘</p>}
      </div>
      <div className="notes-head-actions">
        {syncState === "ready" ? <>
          <button className="ghost-button" type="button" aria-haspopup="dialog" onClick={() => openWheelPanel("contents")}>转盘内容</button>
          <button className="ghost-button" type="button" disabled={working} onClick={() => settingsDirty.current ? setPendingAction({ label: "放弃未保存的设置并换转盘", run: disconnectDevice, area: "access" }) : disconnectDevice()}>换一个转盘</button>
          <button className="ghost-button" type="button" aria-haspopup="dialog" onClick={() => openWheelPanel("editor")}>添加菜品</button>
          <button className="ghost-button" type="button" aria-haspopup="dialog" aria-pressed={wheel?.isOwner === true} onClick={() => openWheelPanel("owner")}>主人模式</button>
        </> : null}
      </div>
    </div>
    {discardPrompt("access")}
    {syncState !== "ready" ? <div className="sync-panel">
      <div className="sync-copy">
        {switchingWheel && <button className="ghost-button" type="button" disabled={syncState === "connecting" && entryMode === "create"} onClick={cancelSwitch}>返回「{wheel?.title}」</button>}
        {syncState === "loading" && <p role="status">正在恢复上次打开的转盘……</p>}
        {legacyCount > 0 && <p className="legacy-notice">检测到这台电脑有 {legacyCount} 条旧笔记。进入主人模式后，可以自动合并到转盘。</p>}
        {syncState !== "loading" && <>
          <div className="access-tabs" role="tablist" aria-label="转盘入口">
            <button type="button" role="tab" disabled={syncState === "connecting"} aria-selected={entryMode === "view"} className={entryMode === "view" ? "is-active" : ""} onClick={() => { releasePasswordFocus(); setEntryMode("view"); setCreateStep("details"); setSyncError(""); }}>查看转盘</button>
            <button type="button" role="tab" disabled={syncState === "connecting"} aria-selected={entryMode === "create"} className={entryMode === "create" ? "is-active" : ""} onClick={() => { releasePasswordFocus(); setEntryMode("create"); setCreateStep("details"); setSyncError(""); }}>新建转盘</button>
          </div>
          {entryMode === "view" ? <form className="sync-form" aria-describedby="wheel-access-error" onSubmit={submitSyncCode}>
            <label>同步码<input type="password" autoComplete="off" value={syncCodeInput} onChange={(event) => setSyncCodeInput(event.currentTarget.value)} onInput={(event) => setSyncCodeInput(event.currentTarget.value)} placeholder="输入别人分享给你的同步码" /></label>
            <button type="submit" disabled={syncState === "connecting" || syncCodeInput.trim().length < 6}>{syncState === "connecting" ? "正在查找……" : syncError ? "重试打开" : "打开"}</button>
          </form> : createStep === "details" ? <form className="create-wheel-form create-wheel-details" noValidate aria-describedby="wheel-access-error" onSubmit={continueCreate}>
            <div className="create-step-copy full">
              <span className="create-step-label">第 1 步 / 2</span>
            </div>
            <label>转盘名称<input name="wheelTitle" type="text" maxLength={50} defaultValue={wheelTitleInput} placeholder="例如：今天吃什么" autoFocus onPointerDown={releasePasswordFocus} required /></label>
            <label>主人署名<input name="ownerName" type="text" maxLength={30} defaultValue={ownerNameInput} placeholder="例如：Lynn" required /></label>
            <button type="submit">下一步：设置访问码</button>
          </form> : <form className="create-wheel-form create-wheel-codes" noValidate aria-describedby="wheel-access-error" onSubmit={(event) => void createNewWheel(event)}>
            <div className="create-step-copy full">
              <span className="create-step-label">第 2 步 / 2</span>
              <strong>设置访问码</strong>
              <p>同步码用于分享，主人码用于管理；两者不能相同。</p>
              <p>转盘“{wheelTitleInput}” · 主人署名“{ownerNameInput}”</p>
            </div>
            <button className="create-back" type="button" disabled={syncState === "connecting"} onClick={() => { releasePasswordFocus(); setCreateStep("details"); setSyncError(""); }}>返回修改名称</button>
            <label>同步码（至少 8 个字符）<input name="syncCode" type="password" autoComplete="off" minLength={8} maxLength={80} placeholder="分享给别人查看" required /></label>
            <label>主人码（至少 8 个字符）<input name="ownerCode" type="password" autoComplete="new-password" minLength={8} maxLength={120} placeholder="只给主人使用" required /></label>
            <label className="full">再次输入主人码<input name="ownerCodeConfirmation" type="password" autoComplete="new-password" minLength={8} maxLength={120} placeholder="再次输入，避免输错" required /></label>
            <button type="submit" disabled={syncState === "connecting"}>{syncState === "connecting" ? "正在创建……" : "创建并进入主人模式"}</button>
          </form>}
        </>}
        {syncError && <p id="wheel-access-error" className="sync-error feedback" role="alert">{syncError}</p>}
      </div>
    </div> : <>
      {message && feedbackArea === "access" && <p className="panel-message feedback" role="status">{message}</p>}
      <div className="notes-layout">
        <div className="wheel-card">
          <div className="wheel-wrap"><div className="wheel-pointer" /><div className="wheel" style={{ background: wheelBackground, transform: `rotate(${rotation}deg)`, "--wheel-duration": spinning ? `${WHEEL_SPIN_DURATION}ms` : "0ms" } as React.CSSProperties} onTransitionEnd={(event) => { if (event.propertyName === "transform") finishSpin(); }} /><span className="wheel-center">{notes.length} 道</span></div>
          <button className="spin-button" type="button" disabled={!notes.length} onClick={spin}>{spinning ? "立即揭晓" : choice ? "再转一下" : "转一下"}</button>
        </div>
        <div className="spin-result" aria-live="polite" aria-atomic="true" aria-busy={spinning}>
          {choice ? <><button type="button" className="spin-choice-details" aria-haspopup="dialog" aria-label={`查看${choice.dish}的完整信息`} onClick={() => openWheelPanel("result")}><span className="spin-choice-lead">就吃这道<span className="spin-choice-more">详情 <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m5 3 5 5-5 5" /></svg></span></span><strong key={choice.id} className="motion-enter">{choice.dish}</strong><span className="spin-choice-meta">{choice.hall}{choice.floor ? ` · ${choice.floor}` : ""}{choice.price !== null && ` · ${formatFoodPrice(choice.price)}`}</span>{choice.remark && <span className="spin-choice-remark">备注：{choice.remark}</span>}</button>{choiceAvailability && <span className={`food-availability availability-${choiceAvailability.tone}`}>{choiceAvailability.label}</span>}</> : <p className="spin-result-hint">{spinning ? "正在为你挑选……" : notes.length ? "转一下，从全部菜品中选这一餐。" : "先添加一道菜，再转一下。"}</p>}
        </div>
    </div>
    <WheelDialog open={open && wheelPanel !== null} title={wheelPanelTitle} focusKey={`${wheelPanel}-${wheel?.canEdit}-${wheel?.isOwner}-${editingNoteId}`} busy={working} onClose={closeWheelPanel}>
    {discardPrompt("dialog")}
    {wheelPanel === "result" && choice && <article className="wheel-result-details"><h3>{choice.dish}</h3><p className="food-place">{choice.hall}{choice.floor ? ` · ${choice.floor}` : ""}{choice.price !== null && ` · ${formatFoodPrice(choice.price)}`}</p>{choiceAvailability && <span className={`food-availability availability-${choiceAvailability.tone}`}>{choiceAvailability.label}</span>}{choice.remark && <p className="food-remark">{choice.remark}</p>}</article>}
    {wheelPanel === "contents" && <div id="food-notes-list" className="notes-list">{notes.length ? notes.map((note) => {
      const availability = availabilityForNote(note, date, time, dayOfWeek);
      return <article className="food-note" key={note.id}>{wheel?.canEdit && <div className="food-actions"><button className="edit-food" type="button" disabled={working} aria-label={`编辑${note.dish}`} onClick={() => confirmDiscard("放弃修改并编辑这道菜", () => editNote(note), note.id)}>编辑</button><button className="delete-food" type="button" disabled={working} aria-label={`删除${note.dish}`} aria-expanded={pendingDelete === note.id} onClick={() => setPendingDelete((current) => current === note.id ? "" : note.id)}>删除</button></div>}<h4>{note.dish}</h4><div className="food-place">{note.hall}{note.floor ? ` · ${note.floor}` : ""}</div><div className="food-meta">{note.price !== null && <span className="food-price">{formatFoodPrice(note.price)}</span>}{availability && <span className={`food-availability availability-${availability.tone}`}>{availability.label}</span>}<time>{formatSavedAt(note.createdAt)}</time>{note.author && <span className="food-author">署名：{note.author}</span>}</div>{note.remark && <p className="food-remark">{note.remark}</p>}{discardPrompt(note.id)}{pendingDelete === note.id && <div className="inline-confirm motion-enter"><span>删除后无法恢复。</span><button type="button" disabled={working} onClick={() => setPendingDelete("")}>保留</button><button type="button" className="danger-button" disabled={working} onClick={() => void deleteNote(note)}>确认删除</button></div>}</article>;
    }) : <div className="notes-empty">这个转盘还没有内容。<button className="ghost-button" type="button" onClick={() => openWheelPanel("editor")}>添加第一道菜</button></div>}<div className="notes-refresh"><button className="ghost-button" type="button" disabled={working} onClick={() => void refreshNotes()}>刷新内容</button>{message && feedbackArea === "list" && <p className="feedback" role="status">{message}</p>}</div></div>}

{wheelPanel === "editor" && wheel?.canEdit && <section className="notes-editor-section" aria-label="编辑转盘内容">
<form ref={notesFormRef} className="notes-form" onSubmit={saveNote} aria-busy={working} inert={working}>
        {!wheel.isOwner && <label className="full signature-field">本次编辑署名<input type="text" value={guestName} maxLength={30} placeholder="别人会看到这个昵称" required onChange={(event) => setGuestName(event.currentTarget.value)} onInput={(event) => setGuestName(event.currentTarget.value)} /></label>}
        <label className="note-hall-field">食堂<WebSelect label="食堂" value={hall} required onChange={(value) => { setHall(value); setFloor(""); }} options={[{ value: "", label: "请选择食堂" }, ...HALL_GROUPS.flatMap((group) => group.halls.map((name) => ({ value: name, label: name, group: group.campus })))]} /></label>
        <label className="note-floor-field">楼层 / 档口（选填）<WebSelect label="楼层 / 档口（选填）" value={floor} disabled={!hall || !floorOptions.length} onChange={setFloor} options={[{ value: "", label: hall ? "不指定楼层 / 档口" : "请先选择食堂" }, ...floorOptions.map((name) => ({ value: name, label: name }))]} /></label>
        <label>菜名<input type="text" aria-label="菜名" value={dish} maxLength={60} placeholder="例如：可乐鸡翅" required onChange={(event) => setDish(event.currentTarget.value)} onInput={(event) => setDish(event.currentTarget.value)} /></label>
        <label>价格（选填）<div className="price-field"><span>¥</span><input value={price} type="number" min="0" max="9999" step="0.01" inputMode="decimal" placeholder="15.00" onChange={(event) => setPrice(event.currentTarget.value)} onInput={(event) => setPrice(event.currentTarget.value)} /></div></label>
        <label className="full">备注（选填）<textarea value={remark} maxLength={200} placeholder="例如：微辣、窗口在东侧，下次还想吃" onChange={(event) => setRemark(event.currentTarget.value)} onInput={(event) => setRemark(event.currentTarget.value)} /></label>
        <div className="form-actions"><button className="save-food" type="submit" disabled={working}>{working && feedbackArea === "editor" ? "保存中……" : editingNoteId ? "保存修改" : "添加菜品"}</button>{editingNoteId && <button className="cancel-edit" type="button" onClick={() => confirmDiscard("放弃这次修改", cancelEditing)}>取消修改</button>}</div>
      </form>
      {discardPrompt("editor")}
      {message && feedbackArea === "editor" && <p className="feedback" role="status">{message}</p>}
</section>}
    {(wheelPanel === "owner" || (wheelPanel === "editor" && !wheel?.canEdit)) && <section className={`owner-access ${!wheel?.ownerSetupRequired && !wheel?.isOwner ? "owner-unlock" : ""}`} aria-labelledby="owner-access-title">
      {wheel?.ownerSetupRequired ? <>
        <div className="owner-access-copy"><span>首次设置</span><h3 id="owner-access-title">给原来的转盘设置主人码</h3><p>原有笔记已经保留。设置完成后，你才能继续编辑它们。</p></div>
        <form className="owner-form" onSubmit={(event) => void claimLegacyOwner(event)}>
          <label>主人署名<input type="text" value={ownerNameInput} maxLength={30} onPointerDown={releasePasswordFocus} onChange={(event) => setOwnerNameInput(event.currentTarget.value)} placeholder="例如：Lynn" /></label>
          <label>新主人码<input type="password" autoComplete="new-password" value={ownerCodeInput} onChange={(event) => setOwnerCodeInput(event.currentTarget.value)} onInput={(event) => setOwnerCodeInput(event.currentTarget.value)} placeholder="至少 8 个字符" /></label>
          <label>再次输入<input type="password" autoComplete="new-password" value={ownerCodeConfirmation} onChange={(event) => setOwnerCodeConfirmation(event.currentTarget.value)} onInput={(event) => setOwnerCodeConfirmation(event.currentTarget.value)} placeholder="再次输入主人码" /></label>
          <button type="submit" disabled={working}>设置主人码</button>
        </form>
      </> : wheel?.isOwner ? <>
        <div className="owner-access-copy"><h3 id="owner-access-title">转盘设置</h3></div>
        <form className="owner-settings" key={activeSyncCode} onSubmit={(event) => void saveWheelSettings(event)} inert={working}>
          <label>转盘名称<input name="wheelTitle" type="text" maxLength={50} defaultValue={wheel.title} onPointerDown={releasePasswordFocus} onInput={(event) => { settingsDirty.current = true; setWheelTitleInput(event.currentTarget.value); }} /></label>
          <label>主人署名<input name="ownerName" type="text" maxLength={30} defaultValue={wheel.ownerName} onPointerDown={releasePasswordFocus} onInput={(event) => { settingsDirty.current = true; setOwnerNameInput(event.currentTarget.value); }} /></label>
          <label className="edit-permission"><input type="checkbox" checked={guestEditsDraft} onChange={updateGuestEditing} /><span><strong>允许访客编辑</strong><small>有同步码的人可添加、修改和删除菜品，编辑时需署名。</small></span></label>
          <div className="owner-actions"><button type="submit" disabled={working}>{working && feedbackArea === "owner" ? "保存中……" : "保存设置"}</button><button className="secondary-button" type="button" disabled={working} onClick={() => settingsDirty.current ? setPendingAction({ label: "放弃设置并退出主人模式", run: () => void lockOwnerMode(), area: "owner" }) : void lockOwnerMode()}>退出主人模式</button></div>
        </form>
      </> : <>
        <div className="owner-access-copy"><h3 id="owner-access-title">{wheelPanel === "editor" ? "需要编辑权限" : "输入主人码"}</h3><p>{wheelPanel === "editor" ? "当前没有编辑权限，输入主人码后即可添加菜品。" : wheel?.allowGuestEdits ? "访客可编辑菜品；修改名称和权限需进入主人模式。" : "进入后可编辑菜品和转盘设置。"}</p></div>
        <form className="unlock-form" onSubmit={(event) => void unlockOwner(event)}>
          <label>主人码<input type="password" autoComplete="current-password" value={ownerCodeInput} onChange={(event) => setOwnerCodeInput(event.currentTarget.value)} onInput={(event) => setOwnerCodeInput(event.currentTarget.value)} placeholder="请输入主人码" /></label>
          <button type="submit" disabled={working || ownerCodeInput.trim().length < 8}>{working ? "正在验证……" : "进入主人模式"}</button>
        </form>
      </>}
      {discardPrompt("owner")}
      {message && feedbackArea === "owner" && <p className="feedback" role="status">{message}</p>}
    </section>}
    </WheelDialog>
    </>}
  </section>;
}

function WheelDialog({ open, title, focusKey, busy, onClose, children }: { open: boolean; title: string; focusKey: string; busy: boolean; onClose: () => void; children: React.ReactNode }) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const pointerStartedOutside = useRef(false);
  useEffect(() => {
    const node = dialog.current;
    if (!open || !node) return;
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    node.showModal();
    document.body.style.overflow = "hidden";
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      node.close();
      document.body.style.overflow = previousOverflow;
      if (returnFocus?.isConnected && returnFocus.getClientRects().length) returnFocus.focus({ preventScroll: true });
    };
  }, [open]);
  useEffect(() => { if (open) closeButton.current?.focus({ preventScroll: true }); }, [open, focusKey]);
  const outside = (event: React.PointerEvent<HTMLDialogElement> | React.MouseEvent<HTMLDialogElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return event.target === event.currentTarget && (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom);
  };
  return <dialog ref={dialog} className="wheel-dialog" aria-labelledby={titleId} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }} onPointerDown={(event) => { pointerStartedOutside.current = outside(event); }} onClick={(event) => { if (!busy && pointerStartedOutside.current && outside(event)) onClose(); pointerStartedOutside.current = false; }}>
    <div className="wheel-dialog-head"><h2 id={titleId}>{title}</h2><button ref={closeButton} type="button" className="ghost-button wheel-dialog-close" aria-label="关闭窗口" disabled={busy} onClick={onClose}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" /></svg></button></div>
    <div className="wheel-dialog-body">{open && children}</div>
  </dialog>;
}

function formatFoodPrice(value: number) { return new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(value); }
function formatSavedAt(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(date); }
