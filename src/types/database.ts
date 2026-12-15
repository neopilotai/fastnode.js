import type { ConnectorName, ConnectorOptions } from "db0";
import type { JsonValue, OptionalDepType, SerializableOptions } from "./_utils.ts";

/** Logical database connection name. Defaults to `"default"`. */
export type DatabaseConnectionName = "default" | (string & {});

/**
 * Database connection configuration specifying a db0 connector and options.
 *
 * @see https://nitro.build/config/storage#database
 * @see https://nitro.build/docs/database
 */
export type DatabaseConnectionConfig = [DatabaseConnectorName] extends [never]
  ? { connector: string; options?: Record<string, JsonValue> }
  : {
      [Name in DatabaseConnectorName]: {
        connector: Name;
        options?: Name extends keyof ConnectorOptions
          ? SerializableOptions<ConnectorOptions[Name]>
          : Record<string, JsonValue>;
      };
    }[DatabaseConnectorName];

/** Connector names (none when `db0` is not installed). */
type DatabaseConnectorName = OptionalDepType<ConnectorName, never>;

/** Map of {@link DatabaseConnectionName} to {@link DatabaseConnectionConfig}. */
export type DatabaseConnectionConfigs = Record<DatabaseConnectionName, DatabaseConnectionConfig>;
