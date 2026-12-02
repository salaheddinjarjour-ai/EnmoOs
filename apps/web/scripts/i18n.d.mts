export interface MessageEntry {
  message: string;
  one?: string;
  places: string[];
}
export interface Leak {
  file: string;
  line: number;
  text: string;
}
export declare const SAME: Set<string>;
export function sourceFiles(): string[];
export function areaOf(file: string): string;
export function areasOf(entry: MessageEntry): string;
export function collectMessages(files?: string[]): { messages: MessageEntry[]; problems: string[] };
export function collectLeaks(files?: string[]): Leak[];
export function placeholders(text: string): string[];
