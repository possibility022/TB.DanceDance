using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Infrastructure.Data.Migrations;

/// <inheritdoc />
public partial class _20261215221829_AddAnonymousShareLinks : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "AnonymousShareLinks",
            schema: "access",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                TokenHash = table.Column<string>(type: "character varying(64)", maxLength: 64, nullable: false),
                GroupId = table.Column<Guid>(type: "uuid", nullable: true),
                EventId = table.Column<Guid>(type: "uuid", nullable: true),
                Name = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                CreatedBy = table.Column<string>(type: "text", nullable: false),
                CreatedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                ExpireAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false),
                RevokedAt = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_AnonymousShareLinks", x => x.Id);
                table.CheckConstraint("CK_AnonymousShareLinks_GroupOrEvent", "(\"GroupId\" IS NOT NULL) <> (\"EventId\" IS NOT NULL)");
                table.CheckConstraint("CK_AnonymousShareLinks_Lifetime", "\"ExpireAt\" > \"CreatedAt\" AND \"ExpireAt\" <= \"CreatedAt\" + INTERVAL '8760 hours'");
                table.ForeignKey(
                    name: "FK_AnonymousShareLinks_Events_EventId",
                    column: x => x.EventId,
                    principalSchema: "access",
                    principalTable: "Events",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_AnonymousShareLinks_Groups_GroupId",
                    column: x => x.GroupId,
                    principalSchema: "access",
                    principalTable: "Groups",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
                table.ForeignKey(
                    name: "FK_AnonymousShareLinks_Users_CreatedBy",
                    column: x => x.CreatedBy,
                    principalSchema: "access",
                    principalTable: "Users",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_AnonymousShareLinks_CreatedBy",
            schema: "access",
            table: "AnonymousShareLinks",
            column: "CreatedBy");

        migrationBuilder.CreateIndex(
            name: "IX_AnonymousShareLinks_EventId",
            schema: "access",
            table: "AnonymousShareLinks",
            column: "EventId");

        migrationBuilder.CreateIndex(
            name: "IX_AnonymousShareLinks_GroupId",
            schema: "access",
            table: "AnonymousShareLinks",
            column: "GroupId");

        migrationBuilder.CreateIndex(
            name: "IX_AnonymousShareLinks_TokenHash",
            schema: "access",
            table: "AnonymousShareLinks",
            column: "TokenHash",
            unique: true);
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "AnonymousShareLinks",
            schema: "access");
    }
}
