/**
 * Composants d'Ecole Directe Plus (vendor/edp, JSX, MIT) ré-exportés pour le code TypeScript du panel.
 * Le code d'EDP n'est pas typé : ses props sont déclarées `any` ici pour pouvoir le reprendre tel quel.
 */
import type { ComponentType } from 'react';
import VButton from '../vendor/edp/components/generic/UserInputs/Button';
import VCheckBox from '../vendor/edp/components/generic/UserInputs/CheckBox';
import VDropDownMenu from '../vendor/edp/components/generic/UserInputs/DropDownMenu';
import VNumberInput from '../vendor/edp/components/generic/UserInputs/NumberInput';
import VRadioButton from '../vendor/edp/components/generic/UserInputs/RadioButton';
import VSegmentedControl from '../vendor/edp/components/generic/UserInputs/SegmentedControl';
import VTabs from '../vendor/edp/components/generic/UserInputs/Tabs';
import VTextInput from '../vendor/edp/components/generic/UserInputs/TextInput';
import VToggleSwitch from '../vendor/edp/components/generic/UserInputs/ToggleSwitch';
import VBottomSheet from '../vendor/edp/components/generic/PopUps/BottomSheet';
import VInfoPopUp from '../vendor/edp/components/generic/PopUps/InfoPopUp';
import VPopUp from '../vendor/edp/components/generic/PopUps/PopUp';
import {
  Tooltip as VTooltip,
  TooltipContent as VTooltipContent,
  TooltipTrigger as VTooltipTrigger,
} from '../vendor/edp/components/generic/PopUps/Tooltip';
import VInfoButton from '../vendor/edp/components/generic/Informative/InfoButton';
import VWarningMessage from '../vendor/edp/components/generic/Informative/WarningMessage';
import VScrollShadedDiv from '../vendor/edp/components/generic/CustomDivs/ScrollShadedDiv';
import VEncodedHTMLDiv from '../vendor/edp/components/generic/CustomDivs/EncodedHTMLDiv';
import {
  Window as VWindow,
  WindowContent as VWindowContent,
  WindowHeader as VWindowHeader,
  WindowsContainer as VWindowsContainer,
  WindowsLayout as VWindowsLayout,
} from '../vendor/edp/components/generic/Window';
import VLoadingAnimation from '../vendor/edp/components/graphics/LoadingAnimation';
import VEmptyStateIllustration from '../vendor/edp/components/graphics/EmptyStateIllustration';
import VGoogleLogo from '../vendor/edp/components/graphics/GoogleLogo';
import VDisplayThemeController from '../vendor/edp/components/generic/UserInputs/DisplayThemeController';
import VKeyboardKey from '../vendor/edp/components/generic/KeyboardKey';
import VPanelLogo from '../vendor/edp/components/graphics/PanelLogo';
import VPanelLogoFullWidth from '../vendor/edp/components/graphics/PanelLogoFullWidth';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = ComponentType<any>;

export const Button = VButton as Any;
export const CheckBox = VCheckBox as Any;
export const DropDownMenu = VDropDownMenu as Any;
export const NumberInput = VNumberInput as Any;
export const RadioButton = VRadioButton as Any;
export const SegmentedControl = VSegmentedControl as Any;
export const Tabs = VTabs as Any;
export const TextInput = VTextInput as Any;
export const ToggleSwitch = VToggleSwitch as Any;
export const BottomSheet = VBottomSheet as Any;
export const InfoPopUp = VInfoPopUp as Any;
export const PopUp = VPopUp as Any;
export const Tooltip = VTooltip as Any;
export const TooltipContent = VTooltipContent as Any;
export const TooltipTrigger = VTooltipTrigger as Any;
export const InfoButton = VInfoButton as Any;
export const WarningMessage = VWarningMessage as Any;
export const ScrollShadedDiv = VScrollShadedDiv as Any;
export const EncodedHTMLDiv = VEncodedHTMLDiv as Any;
export const Window = VWindow as Any;
export const WindowContent = VWindowContent as Any;
export const WindowHeader = VWindowHeader as Any;
export const WindowsContainer = VWindowsContainer as Any;
export const WindowsLayout = VWindowsLayout as Any;
export const LoadingAnimation = VLoadingAnimation as Any;
export const EmptyStateIllustration = VEmptyStateIllustration as Any;
export const GoogleLogo = VGoogleLogo as Any;
export const DisplayThemeController = VDisplayThemeController as Any;
export const KeyboardKey = VKeyboardKey as Any;
export const PanelLogo = VPanelLogo as Any;
export const PanelLogoFullWidth = VPanelLogoFullWidth as Any;

// Icônes d'EDP utilisées par les pages du panel.
import VAccountIcon from '../vendor/edp/components/graphics/AccountIcon';
import VKeyIcon from '../vendor/edp/components/graphics/KeyIcon';
import VSettingsIcon from '../vendor/edp/components/graphics/SettingsIcon';
import VClockIcon from '../vendor/edp/components/graphics/ClockIcon';
import VEditIcon from '../vendor/edp/components/graphics/EditIcon';
import VDeleteIcon from '../vendor/edp/components/graphics/DeleteIcon';
import VTrashIcon from '../vendor/edp/components/graphics/TrashIcon';
import VPadlockIcon from '../vendor/edp/components/graphics/PadlockIcon';
import VPlus from '../vendor/edp/components/graphics/Plus';
import VHomeworksIcon from '../vendor/edp/components/graphics/HomeworksIconOfficial';
import VFolderIcon from '../vendor/edp/components/graphics/FolderIcon';
import VOpenInTab from '../vendor/edp/components/graphics/OpenInTab';
import VSendIcon from '../vendor/edp/components/graphics/SendIcon';
import VInboxIcon from '../vendor/edp/components/graphics/InboxIcon';
import VArchiveIcon from '../vendor/edp/components/graphics/ArchiveIcon';
import VRefreshIcon from '../vendor/edp/components/graphics/RefreshIcon';
import VPrintIcon from '../vendor/edp/components/graphics/PrintIcon';
import VDownloadIcon from '../vendor/edp/components/graphics/DownloadIcon';
import VMarkAsUnread from '../vendor/edp/components/graphics/MarkAsUnread';
import VDropDownArrow from '../vendor/edp/components/graphics/DropDownArrow';
import VMessagingIcon from '../vendor/edp/components/graphics/MessagingIcon';
import VBackArrow from '../vendor/edp/components/graphics/BackArrow';
import VExtensionIcon from '../vendor/edp/components/graphics/ExtensionIcon';
import VSunIcon from '../vendor/edp/components/graphics/SunIcon';
import VPatchNotesIcon from '../vendor/edp/components/graphics/PatchNotesIcon';
import VInbox from '../vendor/edp/components/app/Messaging/Inbox';
import VMessageReader from '../vendor/edp/components/app/Messaging/MessageReader';
export const AccountIcon = VAccountIcon as Any;
export const ClockIcon = VClockIcon as Any;
export const EditIcon = VEditIcon as Any;
export const DeleteIcon = VDeleteIcon as Any;
export const TrashIcon = VTrashIcon as Any;
export const PlusIcon = VPlus as Any;
export const HomeworksIcon = VHomeworksIcon as Any;
export const FolderIcon = VFolderIcon as Any;
export const OpenInTab = VOpenInTab as Any;
export const SendIcon = VSendIcon as Any;
export const KeyIcon = VKeyIcon as Any;
export const SettingsIcon = VSettingsIcon as Any;
export const PadlockIcon = VPadlockIcon as Any;
export const InboxIcon = VInboxIcon as Any;
export const ArchiveIcon = VArchiveIcon as Any;
export const RefreshIcon = VRefreshIcon as Any;
export const PrintIcon = VPrintIcon as Any;
export const DownloadIcon = VDownloadIcon as Any;
export const MarkAsUnreadIcon = VMarkAsUnread as Any;
export const DropDownArrow = VDropDownArrow as Any;
export const MessagingIcon = VMessagingIcon as Any;
export const BackArrow = VBackArrow as Any;
export const ExtensionIcon = VExtensionIcon as Any;
export const SunIcon = VSunIcon as Any;
export const PatchNotesIcon = VPatchNotesIcon as Any;
export const Inbox = VInbox as Any;
export const MessageReader = VMessageReader as Any;
