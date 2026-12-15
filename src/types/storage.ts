import type { BuiltinDriverName, BuiltinDriverOptions } from "unstorage";
import type { JsonValue, OptionalDepType, SerializableOptions } from "./_utils.ts";

/** Driver name (module id or alias) of a driver that is not builtin. */
type CustomDriverName = string & { _custom?: any };

/**
 * Mount configuration for a builtin `unstorage` driver.
 *
 * Driver options are inferred from the `driver` name.
 */
export type BuiltinKVMount = {
  [Name in KVDriverName]: { driver: Name } & (Name extends keyof BuiltinDriverOptions
    ? SerializableOptions<BuiltinDriverOptions[Name]>
    : unknown);
}[KVDriverName];

/** Builtin driver names (none when `unstorage` is not installed). */
type KVDriverName = OptionalDepType<BuiltinDriverName, never>;

/** Mount configuration for a custom driver (module id or alias). */
export type CustomKVMount = {
  driver: CustomDriverName;
  [option: string]: JsonValue;
};

export type KVMount = BuiltinKVMount | CustomKVMount;

/**
 * KV mount configuration mapping mount points to driver options.
 *
 * Keys are mount-point paths; values specify the unstorage driver
 * and its options.
 *
 * @see https://nitro.build/config/storage#kv
 * @see https://nitro.build/docs/storage
 */
export interface KVMounts {
  [path: string]: KVMount;
}

/** @deprecated Use {@link KVMount}. */
export type StorageMount = KVMount;

/** @deprecated Use {@link KVMounts}. */
export type StorageMounts = KVMounts;
