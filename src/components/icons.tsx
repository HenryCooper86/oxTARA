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
  BatteryChargingIcon,
  BookOpenTextIcon,
  BooksIcon,
  BrainIcon,
  BroadcastIcon,
  CameraIcon,
  CarProfileIcon,
  CaretDownIcon,
  CaretRightIcon,
  CellTowerIcon,
  ChargingStationIcon,
  CheckIcon,
  ChartPieIcon,
  CircuitryIcon,
  CloudArrowDownIcon,
  CloudIcon,
  ColumnsIcon,
  CopyIcon,
  DatabaseIcon,
  DesktopIcon,
  DeviceMobileIcon,
  DiscIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  FlowArrowIcon,
  GaugeIcon,
  GearSixIcon,
  GlobeHemisphereWestIcon,
  HardDriveIcon,
  HouseIcon,
  KeyIcon,
  KeyboardIcon,
  CommandIcon,
  ListIcon,
  LockKeyIcon,
  MagnifyingGlassIcon,
  MagnifyingGlassMinusIcon,
  MagnifyingGlassPlusIcon,
  MoonIcon,
  MapTrifoldIcon,
  MonitorIcon,
  PaperPlaneTiltIcon,
  PencilSimpleIcon,
  PlusIcon,
  PlugIcon,
  PlugsConnectedIcon,
  PulseIcon,
  ScalesIcon,
  ScanIcon,
  SealCheckIcon,
  ShareNetworkIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  SidebarSimpleIcon,
  SparkleIcon,
  SteeringWheelIcon,
  SunIcon,
  TreeIcon,
  TrashIcon,
  UploadSimpleIcon,
  UserIcon,
  UsersIcon,
  WarningIcon,
  XIcon,
  type IconProps,
} from "@phosphor-icons/react";

export type { IconProps };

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
export const IconUpload = UploadSimpleIcon;
export const IconArrowLeft = ArrowLeftIcon;
export const IconWarning = WarningIcon;
export const IconCopy = CopyIcon;
export const IconFile = FileTextIcon;
export const IconSearch = MagnifyingGlassIcon;
export const IconKeyboard = KeyboardIcon;
export const IconCommand = CommandIcon;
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
export const IconHome = HouseIcon;
export const IconAnalysis = ChartPieIcon;
export const IconCanvas = ShareNetworkIcon;
export const IconSafety = ShieldWarningIcon;
export const IconAssurance = SealCheckIcon;
export const IconGovernance = ScalesIcon;
export const IconProductAssurance = PulseIcon;
export const IconGuidance = BookOpenTextIcon;
export const IconReports = FileTextIcon;
export const IconBattery = BatteryChargingIcon;
export const IconBroadcast = BroadcastIcon;
export const IconCamera = CameraIcon;
export const IconCellTower = CellTowerIcon;
export const IconChargingStation = ChargingStationIcon;
export const IconCircuitry = CircuitryIcon;
export const IconCloudDownload = CloudArrowDownIcon;
export const IconCloud = CloudIcon;
export const IconDatabase = DatabaseIcon;
export const IconMobile = DeviceMobileIcon;
export const IconDisc = DiscIcon;
export const IconGauge = GaugeIcon;
export const IconGlobe = GlobeHemisphereWestIcon;
export const IconHardDrive = HardDriveIcon;
export const IconKey = KeyIcon;
export const IconMap = MapTrifoldIcon;
export const IconMonitor = MonitorIcon;
export const IconPlug = PlugIcon;
export const IconScan = ScanIcon;
export const IconSteering = SteeringWheelIcon;
export const IconTree = TreeIcon;
export const IconUser = UserIcon;
export const IconUsers = UsersIcon;
export const IconActuator = GearSixIcon;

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
