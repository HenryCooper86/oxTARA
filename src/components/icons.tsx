// Shared application icon set.
//
// Phosphor gives the workbench one coherent, optically balanced icon family
// across navigation, actions, status, and canvas controls. Keeping the legacy
// export names here lets every feature consume that family without duplicating
// icon-library knowledge throughout the app.
import {
  ArrowClockwiseIcon,
  ArrowLeftIcon,
  ArrowsOutSimpleIcon,
  BooksIcon,
  BrainIcon,
  CarProfileIcon,
  CaretDownIcon,
  CaretRightIcon,
  CheckIcon,
  ColumnsIcon,
  CopyIcon,
  DesktopIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  FlowArrowIcon,
  GearSixIcon,
  ListIcon,
  LockKeyIcon,
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  MoonIcon,
  PaperPlaneTiltIcon,
  PencilSimpleIcon,
  PlusIcon,
  PlugsConnectedIcon,
  SealCheckIcon,
  ShareNetworkIcon,
  ShieldCheckIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  SquaresFourIcon,
  SunIcon,
  TrashIcon,
  WarningIcon,
  XIcon,
  type IconProps,
} from "@phosphor-icons/react";

export type { IconProps };

export const IconDashboard = SquaresFourIcon;
export const IconCar = CarProfileIcon;
export const IconShield = ShieldCheckIcon;
export const IconLibrary = BooksIcon;
export const IconSettings = GearSixIcon;
export const IconSparkle = SparkleIcon;
export const IconPlus = PlusIcon;
export const IconTrash = TrashIcon;
export const IconEdit = PencilSimpleIcon;
export const IconChevronDown = CaretDownIcon;
export const IconChevronRight = CaretRightIcon;
export const IconX = XIcon;
export const IconCheck = CheckIcon;
export const IconSend = PaperPlaneTiltIcon;
export const IconDownload = DownloadSimpleIcon;
export const IconArrowLeft = ArrowLeftIcon;
export const IconWarning = WarningIcon;
export const IconCopy = CopyIcon;
export const IconFile = FileTextIcon;
export const IconSearch = MagnifyingGlassIcon;
export const IconZoomIn = MagnifyingGlassPlusIcon;
export const IconZoomOut = MagnifyingGlassMinusIcon;
export const IconFit = ArrowsOutSimpleIcon;
export const IconLayout = ColumnsIcon;
export const IconBrain = BrainIcon;
export const IconMenu = ListIcon;
export const IconRefresh = ArrowClockwiseIcon;
export const IconFlow = FlowArrowIcon;
export const IconConnect = PlugsConnectedIcon;
export const IconLock = LockKeyIcon;
export const IconBadgeCheck = SealCheckIcon;

export const IconSidebar = SidebarSimpleIcon;
export const IconSun = SunIcon;
export const IconMoon = MoonIcon;
export const IconSystemTheme = DesktopIcon;
export const IconNetwork = ShareNetworkIcon;

/** The supplied oxTARA artwork, used as an image rather than recreated in UI code. */
export function IconOxTaraMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      className={className}
      src="/icon-192.png"
      width={size}
      height={size}
      loading="lazy"
      alt=""
      aria-hidden="true"
    />
  );
}
