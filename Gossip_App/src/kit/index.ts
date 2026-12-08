// Components import their own CSS, so no separate style import is required.
// Which unused styles are removed depends on the host bundler.
// kit/stageshow.css explicitly loads every kit style up front.

// The stage: the canvas, the script, the cursor, measuring and playback
export { Stage } from './stage'
export { useLook } from './looks'
export { useReducedMotion } from './reduced-motion'
export { inset, box, between, contains } from './measure'
export type { StageProps, Play, LookTokens } from './stage'
export type { Act, Script } from './act'
export type { Point, Rect, Target } from './measure'
export type { CursorKind, CursorStyle } from './cursor'
export type { Theme, Palette, Fidelity, Layout } from './looks'
export type { KeysAt } from './keys'
export { clock, installVirtualClock } from './clock'
export type { ClockControl } from './clock'

// Frames: windows from real geometry
export { Window, Bar, Text, Prompt, Caret } from './window'
export type { WindowProps, BarProps, TextProps, PromptProps } from './window'

// Motion: behaviors that have to hold up frame by frame
export { Count, Roll, Collapse, States } from './motion'
export type { CountProps } from './motion'
export { EASE, bezier, css as easeCss } from './ease'
export type { EaseName, Bezier } from './ease'

// Small parts & controls
export { Avatar, Icon, Row, Card } from './parts'
export type { AvatarProps, IconName, RowProps } from './parts'
export { Field, Segmented, Badge, Button } from './controls'
export type { FieldProps, ButtonProps } from './controls'
