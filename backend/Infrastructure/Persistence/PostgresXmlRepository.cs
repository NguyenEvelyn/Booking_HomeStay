using System.Xml.Linq;
using Microsoft.AspNetCore.DataProtection.Repositories;
using Npgsql;

namespace HomestayAuth.Api.Infrastructure.Persistence;

// Keeps the ASP.NET Core Data Protection key ring in Postgres. The Render disk is wiped on every deploy, so keys kept
// on the file system were lost and every value protected with them (saved travel document numbers, external-login
// cookies) became unreadable. The table is created here, not in the startup SQL, so it also works with SKIP_SCHEMA_SYNC.
// Keys are stored as plain XML: their confidentiality relies on database access control.
public sealed class PostgresXmlRepository(string connectionString, string? legacyKeyDirectory) : IXmlRepository
{
    private const string CreateTableSql = """
        CREATE TABLE IF NOT EXISTS data_protection_keys (
          friendly_name VARCHAR(200) PRIMARY KEY,
          xml TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        )
        """;

    private readonly object initLock = new();
    private bool initialized;

    public IReadOnlyCollection<XElement> GetAllElements()
    {
        using var connection = Open();
        using var command = new NpgsqlCommand("SELECT xml FROM data_protection_keys ORDER BY created_at", connection);
        using var reader = command.ExecuteReader();
        var elements = new List<XElement>();
        while (reader.Read()) elements.Add(XElement.Parse(reader.GetString(0)));
        return elements;
    }

    public void StoreElement(XElement element, string friendlyName)
    {
        using var connection = Open();
        Insert(connection, friendlyName, element.ToString(SaveOptions.DisableFormatting));
    }

    private NpgsqlConnection Open()
    {
        var connection = new NpgsqlConnection(connectionString);
        try
        {
            connection.Open();
            lock (initLock)
            {
                if (!initialized)
                {
                    using (var create = new NpgsqlCommand(CreateTableSql, connection)) create.ExecuteNonQuery();
                    ImportLegacyKeys(connection);
                    initialized = true;
                }
            }
            return connection;
        }
        catch
        {
            connection.Dispose();
            throw;
        }
    }

    // Keys written by the old file-system repository (local development) are copied once, so values they protected
    // stay readable. Idempotent: the file name is the key's friendly name.
    private void ImportLegacyKeys(NpgsqlConnection connection)
    {
        if (string.IsNullOrWhiteSpace(legacyKeyDirectory) || !Directory.Exists(legacyKeyDirectory)) return;
        foreach (var file in Directory.EnumerateFiles(legacyKeyDirectory, "*.xml"))
            Insert(connection, Path.GetFileNameWithoutExtension(file), XElement.Load(file).ToString(SaveOptions.DisableFormatting));
    }

    private static void Insert(NpgsqlConnection connection, string friendlyName, string xml)
    {
        using var command = new NpgsqlCommand(
            "INSERT INTO data_protection_keys (friendly_name, xml) VALUES (@name, @xml) ON CONFLICT (friendly_name) DO NOTHING", connection);
        command.Parameters.AddWithValue("name", friendlyName);
        command.Parameters.AddWithValue("xml", xml);
        command.ExecuteNonQuery();
    }
}
