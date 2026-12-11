DO $$
    DECLARE
        userId text = '31db6f5c-747d-4f75-9e5f-d953968c2fd2';
    BEGIN
        IF NOT EXISTS (SELECT 1 from access."Users" where "Id" = userId)
        THEN
        RAISE NOTICE 'Dance user NOT found. Inserting dance data.';
        INSERT INTO access."Users" ("Id", "FirstName", "LastName", "Email", "StorageQuotaBytes") VALUES (userId, 'Tom', 'B', 'testemail@email.com', 2000000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('a48b84e0-cc0e-4557-a9e8-25d96aed36e8', '82b39019-d983-44ce-924a-f3fa2f651261', '20240106_131537.mp4', userId, userId, '2024-01-06 12:19:17.000000 +00:00', '2024-01-09 20:44:54.684892 +00:00', '0 years 0 mons 0 days 0 hours 3 mins 40.402 secs', true, '20240106_131537.mp4', '2024-01-10 20:45:49.289257 +00:00', '369b58c5-226d-4bb7-9052-389a9ce52001', 520000000, 180000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('34bfea40-4ea3-40b3-9f22-444c2416c74a', '412fcbe4-9dcc-435c-901f-58c9d71d3972', 'G4 - Ania i Damian - Free Spin + Duck', userId, userId, '2024-01-28 17:21:12.000000 +00:00', '2024-01-28 17:30:08.564591 +00:00', '0 years 0 mons 0 days 0 hours 6 mins 30.766 secs', true, '20240128_173021~2.mp4', '2024-01-29 17:44:30.785360 +00:00', 'e1a92e75-82cb-4777-8efc-1802df6ed03a', 910000000, 350000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('43e4d723-5363-4b38-8ccc-182ca2a4cde2', 'fd040bc4-3d09-4b42-829f-b036a1875d53', '20240107_143311.mp4', userId, userId, '2024-01-07 13:35:11.000000 +00:00', '2024-01-08 21:50:05.623824 +00:00', '0 years 0 mons 0 days 0 hours 1 mins 59.114 secs', true, '20240107_143311.mp4', '2024-01-10 18:33:00.568537 +00:00', 'c8b32519-2149-4194-82b7-62c521701144', 260000000, 95000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('c4029eb1-23ad-417b-9a3b-1b2ad4751c0b', 'abab3514-39f0-47d6-ba16-f8ec6b532db4', 'Promenada', userId, userId, '2024-03-13 18:02:29.000000 +00:00', '2024-03-16 20:14:21.957149 +00:00', '0 years 0 mons 0 days 0 hours 1 mins 47.822 secs', true, '20240313_190040.mp4', '2024-03-17 20:36:19.362409 +00:00', 'c6f3ad7c-c9ad-4351-9130-cf0cafc537b3', 230000000, 85000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('3af95d10-6f34-405f-8a0a-a6b1165b347a', '9ae02f12-e123-4548-931d-c5281b922bc5', 'Nie ma złej nogi! ', userId, userId, '2023-12-20 18:09:13.000000 +00:00', '2023-12-22 21:53:42.231672 +00:00', '0 years 0 mons 0 days 0 hours 5 mins 21.331 secs', true, '20231220_190350.mp4', '2024-01-04 21:48:03.234641 +00:00', 'e7d2e188-08fb-4e91-a733-6781c7e6c117', 720000000, 260000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('96102f89-e4ad-41ca-8849-6383b01cdc91', 'f91bded0-8de3-4cfd-bd79-1f6dbe5de5e6', 'LVL2 - Jordan Tatiana - Upper level basics', userId, userId, '2024-01-07 17:20:49.000000 +00:00', '2024-01-08 21:51:19.751431 +00:00', '0 years 0 mons 0 days 0 hours 3 mins 17.957 secs', true, '20240107_181730.mp4', '2024-01-10 17:40:55.849553 +00:00', '65c4fb12-a62c-4a25-91cf-d4d564c9fffd', 460000000, 165000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('9b799583-73bf-4e62-a260-08c59b47f6d8', '161ddf84-d0a9-488c-9f9a-948e79687fe7', 'lvl 2 - Jakub & Emeline - Slingshot', userId, userId, '2024-01-06 13:35:17.000000 +00:00', '2024-01-08 21:49:14.823120 +00:00', '0 years 0 mons 0 days 0 hours 4 mins 52.131 secs', true, '20240106_143024.mp4', '2024-01-10 18:48:34.117999 +00:00', '0e545e5c-aa9a-4858-8c95-35c6eeb6f2a0', 640000000, 230000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('5971a544-17c6-4aac-ba60-32d9f52aea5e', '0dda7622-cca4-4918-8aaa-30edd8d623b8', '20231221_225245.mp4', userId, userId, '2023-12-21 21:57:57.000000 +00:00', '2023-12-22 21:54:45.942340 +00:00', '0 years 0 mons 0 days 0 hours 5 mins 10.755 secs', true, '20231221_225245.mp4', '2024-01-05 01:35:49.663196 +00:00', '35AA29FE-818E-48DB-8221-9C043E0AB7D8', 690000000, 250000000);

        -- private videos
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('8a362191-da3a-4828-8e02-841da50a9cf1', '5c45fc7e-5697-495e-953a-637d1cef0869', 'private1.mp4', userId, userId, '2023-12-21 21:57:57.000000 +00:00', '2023-12-22 21:54:45.942340 +00:00', '0 years 0 mons 0 days 0 hours 5 mins 10.755 secs', true, '20231221_225245.mp4', '2024-01-05 01:35:49.663196 +00:00', '235D5C7D-1666-4263-A9A0-4F347F5D3F0C', 690000000, 250000000);
        INSERT INTO video."Videos" ("Id", "BlobId", "Name", "UploadedByUserId", "OwnerUserId", "RecordedDateTime", "SharedDateTime", "Duration", "Converted", "FileName", "LockedTill", "SourceBlobId", "SourceBlobSize", "ConvertedBlobSize") VALUES ('1ef8ee56-3d38-4ac5-b2b4-920a47b09241', '7c33e56e-6c66-433a-810b-f4863aea9915', 'private2.mp4', userId, userId, '2023-12-21 21:57:57.000000 +00:00', '2023-12-22 21:54:45.942340 +00:00', '0 years 0 mons 0 days 0 hours 5 mins 10.755 secs', true, '20231221_225245.mp4', '2024-01-05 01:35:49.663196 +00:00', '0406DB3A-73D1-4408-AD23-815474A89391', 690000000, 250000000);

            INSERT INTO access."Events" ("Id", "Name", "Date", "Type", "Owner") VALUES ('25fac427-1332-4fd8-98b1-5ae572b8da01', 'Warsztaty - Rama - 2022', '2022-10-01 00:00:00.000000 +00:00', 0, userId);
            INSERT INTO access."Events" ("Id", "Name", "Date", "Type", "Owner") VALUES ('6e78f313-7fcc-497e-b8c4-c87a6a9551e9', 'Warsztaty - Footworki - 2022', '2022-07-02 00:00:00.000000 +00:00', 0, userId);

            INSERT INTO access."Groups" ("Id", "Name", "SeasonStart", "SeasonEnd") VALUES ('2a7554e4-0dc3-4f92-be4c-e4463adf1cee', 'Czwartki 21:30', '2023-09-01', '2024-08-31');
            INSERT INTO access."Groups" ("Id", "Name", "SeasonStart", "SeasonEnd") VALUES ('7c30e3cc-e6d8-4cf7-8b64-eba68efa5366', 'Środy 18:00', '2023-10-01', '2024-09-30');

            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), 'a48b84e0-cc0e-4557-a9e8-25d96aed36e8', userId, null, '2a7554e4-0dc3-4f92-be4c-e4463adf1cee');
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '34bfea40-4ea3-40b3-9f22-444c2416c74a', userId, null, '2a7554e4-0dc3-4f92-be4c-e4463adf1cee');
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '43e4d723-5363-4b38-8ccc-182ca2a4cde2', userId, null, '7c30e3cc-e6d8-4cf7-8b64-eba68efa5366');
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), 'c4029eb1-23ad-417b-9a3b-1b2ad4751c0b', userId, null, '7c30e3cc-e6d8-4cf7-8b64-eba68efa5366');
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '3af95d10-6f34-405f-8a0a-a6b1165b347a', userId, '25fac427-1332-4fd8-98b1-5ae572b8da01', null);
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '96102f89-e4ad-41ca-8849-6383b01cdc91', userId, '25fac427-1332-4fd8-98b1-5ae572b8da01', null);
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '9b799583-73bf-4e62-a260-08c59b47f6d8', userId, '6e78f313-7fcc-497e-b8c4-c87a6a9551e9', null);
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '5971a544-17c6-4aac-ba60-32d9f52aea5e', userId, '6e78f313-7fcc-497e-b8c4-c87a6a9551e9', null);
            -- private videos
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '8a362191-da3a-4828-8e02-841da50a9cf1', userId, null, null);
            INSERT INTO access."SharedWith" ("Id", "VideoId", "UserId", "EventId", "GroupId") VALUES (gen_random_uuid(), '1ef8ee56-3d38-4ac5-b2b4-920a47b09241', userId, null, null);
            
            INSERT INTO access."AssingedToEvents" ("Id", "EventId", "UserId") VALUES (gen_random_uuid(), '25fac427-1332-4fd8-98b1-5ae572b8da01', userId);
            INSERT INTO access."AssingedToEvents" ("Id", "EventId", "UserId") VALUES (gen_random_uuid(), '6e78f313-7fcc-497e-b8c4-c87a6a9551e9', userId);

            INSERT INTO access."AssingedToGroups" ("Id", "GroupId", "UserId", "WhenJoined") VALUES (gen_random_uuid(), '2a7554e4-0dc3-4f92-be4c-e4463adf1cee', userId, '2022-02-01 19:28:47.258000 +00:00');
            INSERT INTO access."AssingedToGroups" ("Id", "GroupId", "UserId", "WhenJoined") VALUES (gen_random_uuid(), '7c30e3cc-e6d8-4cf7-8b64-eba68efa5366', userId, '2022-02-01 19:28:47.258000 +00:00');

            -- Make Tom B an admin of both groups so group access requests are visible/approvable
            -- (events are approvable via Events.Owner; groups need a GroupsAdmins row).
            INSERT INTO access."GroupsAdmins" ("Id", "GroupId", "UserId") VALUES (gen_random_uuid(), '2a7554e4-0dc3-4f92-be4c-e4463adf1cee', userId);
            INSERT INTO access."GroupsAdmins" ("Id", "GroupId", "UserId") VALUES (gen_random_uuid(), '7c30e3cc-e6d8-4cf7-8b64-eba68efa5366', userId);
        ELSE
            RAISE NOTICE 'Dance user found. Skipping insert.';
        end if;

    END $$;

-- Second dev user (testemail2@email.com): limited access on purpose. Member of a single
-- group ("Środy 18:00") and no events, so this user only sees the videos shared to that
-- group (43e4d723..., c4029eb1...). Useful for testing per-user visibility/access boundaries.
DO $$
    DECLARE
        userId text = '9f1c8e2a-4b6d-4c3e-8a7f-2d5e6b1a0c34';
    BEGIN
        IF NOT EXISTS (SELECT 1 from access."Users" where "Id" = userId)
        THEN
        RAISE NOTICE 'Second dance user NOT found. Inserting dance data.';
        INSERT INTO access."Users" ("Id", "FirstName", "LastName", "Email", "StorageQuotaBytes") VALUES (userId, 'Tom2', 'B', 'testemail2@email.com', 2000000000);

        INSERT INTO access."AssingedToGroups" ("Id", "GroupId", "UserId", "WhenJoined") VALUES (gen_random_uuid(), '7c30e3cc-e6d8-4cf7-8b64-eba68efa5366', userId, '2022-02-01 19:28:47.258000 +00:00');
        ELSE
            RAISE NOTICE 'Second dance user found. Skipping insert.';
        end if;

    END $$;


-- Databases seeded before the groups had season dates keep the column default (-infinity) and the
-- insert above never runs again for them, so fill the dates in here. Safe to run repeatedly.
UPDATE access."Groups" SET "SeasonStart" = '2023-09-01', "SeasonEnd" = '2024-08-31'
    WHERE "Id" = '2a7554e4-0dc3-4f92-be4c-e4463adf1cee' AND "SeasonStart" < '0002-01-01';
UPDATE access."Groups" SET "SeasonStart" = '2023-10-01', "SeasonEnd" = '2024-09-30'
    WHERE "Id" = '7c30e3cc-e6d8-4cf7-8b64-eba68efa5366' AND "SeasonStart" < '0002-01-01';
