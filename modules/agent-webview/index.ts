import { requireNativeModule, requireNativeView } from "expo";
import type { Ref } from "react";
import type { ViewProps } from "react-native";

export interface AgentWebViewRef {
  load(url: string): Promise<void>;
  /** Name of the file saved since the last call, or null. */
  downloaded(): Promise<string | null>;
  back(): Promise<void>;
  reload(): Promise<void>;
  run(source: string): Promise<string | null>;
  clearData(): Promise<void>;
}
interface Props extends ViewProps {
  ref?: Ref<AgentWebViewRef>;
  script: string;
  /** Exact origins that may open without https. */
  insecure: string[];
  approved: string[] | null;
  onPage?(e: { nativeEvent: { url: string; loading: boolean } }): void;
  onBlocked?(e: { nativeEvent: { host: string; scheme: string } }): void;
}
interface NativeApi {
  isSupported(): boolean;
  hardenWindow(): Promise<void>;
  setPrivate(on: boolean): Promise<void>;
  postJson(url: string, headers: Record<string, string>, body: string, timeoutMs: number): Promise<{ status: number; body: string }>;
}

export const native = requireNativeModule<NativeApi>("AgentWebView");
export const AgentWebView = requireNativeView<Props>("AgentWebView");
