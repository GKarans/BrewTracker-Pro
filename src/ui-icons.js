import {
  ArrowLeft, ArrowRightLeft, Bell, BellRing, CalendarCheck, ChartNoAxesCombined,
  CheckCheck, ChevronRight, Circle, CircleCheck, CircleCheckBig, CloudCog, CloudOff,
  createElement, Download, FileDown, Files, Gauge, History, Info, KeyRound,
  LayoutDashboard, LayoutGrid, List, ListTodo, PackageCheck, Pencil, Plus, Save, Settings,
  ShieldCheck, Sparkles, ToggleRight, Trash2, TriangleAlert, Undo2, Upload, UserPlus,
  UserRound, Waves, X,
} from "lucide";

export const ICON_COMPONENTS = {
  ArrowLeft, ArrowRightLeft, Bell, BellRing, CalendarCheck, ChartNoAxesCombined,
  CheckCheck, ChevronRight, Circle, CircleCheck, CircleCheckBig, CloudCog, CloudOff,
  Download, FileDown, Files, Gauge, History, Info, KeyRound, LayoutDashboard,
  LayoutGrid, List, ListTodo, PackageCheck, Pencil, Plus, Save, Settings, ShieldCheck,
  Sparkles, ToggleRight, Trash2, TriangleAlert, Undo2, Upload, UserPlus, UserRound,
  Waves, X,
};

export function renderIconSvg(name, size = 20) {
  const component = ICON_COMPONENTS[name];
  if (!component) throw new Error(`Lietotāja saskarnē nav reģistrēta ikona: ${String(name)}.`);
  return createElement(component, { width: size, height: size, "stroke-width": 2.2 }).outerHTML;
}
