using System;
using System.Collections.Generic;
using System.IO;
using NAPS2.Wia;

public static class NativeDuplexScan
{
    public static string[] Capture(string deviceId, string directory, int maxPages, bool legacy, bool duplex)
    {
        string stage = "חיבור לסורק";
        bool transferStarted = false;
        try
        {
            using (var manager = new WiaDeviceManager(legacy ? WiaVersion.Wia10 : WiaVersion.Wia20))
            using (var device = manager.FindDevice(deviceId))
            {
                stage = "בחירת מזין המסמכים";
                var items = device.GetSubItems();
                try
                {
                    WiaItem feeder;
                    if (legacy)
                    {
                        feeder = null;
                        foreach (var item in items)
                        {
                            feeder = item;
                            break;
                        }
                    }
                    else
                    {
                        feeder = FindFeeder(items);
                    }
                    if (feeder == null)
                        throw new InvalidOperationException("הדרייבר לא הציג מזין מסמכים זמין.");

                    stage = duplex ? "הגדרת המזין לסריקה דו־צדדית" : "הגדרת המזין לסריקה חד־צדדית";
                    var handling = legacy
                        ? device.Properties.GetOrNull(WiaPropertyId.DPS_DOCUMENT_HANDLING_SELECT)
                        : feeder.Properties.GetOrNull(WiaPropertyId.IPS_DOCUMENT_HANDLING_SELECT);
                    if (handling == null)
                        throw new InvalidOperationException("הדרייבר לא חשף את הגדרת צדדי הסריקה.");

                    int requested = legacy ? WiaPropertyValue.FEEDER : 0;
                    if (duplex)
                        requested |= WiaPropertyValue.DUPLEX;
                    if (!legacy && !duplex)
                    {
                        // FRONT_ONLY. Some drivers instead expect zero (DUPLEX cleared).
                        try { handling.Value = 32; }
                        catch (WiaException) { handling.Value = requested; }
                    }
                    else
                        handling.Value = requested;
                    int selected = (int)handling.Value;
                    if (duplex != ((selected & WiaPropertyValue.DUPLEX) != 0) ||
                        (legacy && (selected & WiaPropertyValue.FEEDER) == 0))
                        throw new InvalidOperationException("הדרייבר לא אישר את מצב המזין שנבחר.");

                    if (!legacy)
                    {
                        stage = "הגדרת מספר העמודים במזין";
                        var pages = feeder.Properties.GetOrNull(WiaPropertyId.IPS_PAGES);
                        // Some WIA 2.0 drivers manage this internally and omit the property.
                        if (pages != null && (int)pages.Value != WiaPropertyValue.ALL_PAGES)
                            pages.Value = WiaPropertyValue.ALL_PAGES;
                    }

                    stage = "העברת תמונות מהמזין";
                    transferStarted = true;
                    return DownloadPages(feeder, directory, maxPages, legacy);
                }
                finally
                {
                    foreach (var item in items)
                        item.Dispose();
                }
            }
        }
        // Null allows Automation for flatbeds and older drivers, only before
        // paper can move. An empty array means the feeder was actually empty.
        catch (Exception error)
        {
            if (!legacy && !duplex && !transferStarted)
                return null;
            var wia = error as WiaException;
            if (wia == null) throw;
            if (wia.ErrorCode == WiaErrorCodes.PAPER_EMPTY && transferStarted)
                return new string[0];
            throw new InvalidOperationException(stage + ": " + error.Message, error);
        }
    }

    public static string[] CaptureFlatbed(string deviceId, string directory)
    {
        bool transferStarted = false;
        try
        {
            using (var manager = new WiaDeviceManager(WiaVersion.Wia20))
            using (var device = manager.FindDevice(deviceId))
            {
                var items = device.GetSubItems();
                try
                {
                    foreach (var item in items)
                    {
                        string name = item.Name();
                        if (!string.Equals(name, "Flatbed", StringComparison.OrdinalIgnoreCase) &&
                            !string.Equals(name, "Platen", StringComparison.OrdinalIgnoreCase))
                            continue;

                        transferStarted = true;
                        return DownloadPages(item, directory, 1, false);
                    }
                    return null;
                }
                finally
                {
                    foreach (var item in items)
                        item.Dispose();
                }
            }
        }
        catch (Exception error)
        {
            // Automation can try other driver representations only before a transfer starts.
            if (!transferStarted)
                return null;
            throw new InvalidOperationException("העברת תמונה ממשטח הסריקה נכשלה: " + error.Message, error);
        }
    }

    private static WiaItem FindFeeder(IEnumerable<WiaItem> items)
    {
        WiaItem matchingProperties = null;
        int matches = 0;
        foreach (var item in items)
        {
            // The bundled WIA library cannot read all GUID-valued category properties.
            if (string.Equals(item.Name(), "Feeder", StringComparison.OrdinalIgnoreCase))
                return item;
            if (item.Properties.GetOrNull(WiaPropertyId.IPS_PAGES) != null &&
                item.Properties.GetOrNull(WiaPropertyId.IPS_DOCUMENT_HANDLING_SELECT) != null)
            {
                matchingProperties = item;
                matches++;
            }
        }
        return matches == 1 ? matchingProperties : null;
    }

    private static string[] DownloadPages(WiaItem feeder, string directory, int maxPages, bool legacy)
    {
        var paths = new List<string>();
        Exception captureError = null;
        long totalBytes = 0;
        using (var transfer = feeder.StartTransfer())
        {
            transfer.PageScanned += (sender, page) =>
            {
                using (var source = page.Stream)
                {
                    try
                    {
                        if (paths.Count >= maxPages)
                            throw new InvalidOperationException("The scanner returned more than " + maxPages + " sides.");
                        if (source.Length <= 0 || source.Length > 512L * 1024 * 1024 - totalBytes)
                            throw new InvalidOperationException("The scanner returned empty or oversized image data.");

                        string output = Path.Combine(directory, "native-" + (paths.Count + 1).ToString("D3") + ".img");
                        using (var destination = new FileStream(output, FileMode.CreateNew, FileAccess.Write))
                        {
                            source.Position = 0;
                            source.CopyTo(destination);
                            totalBytes += destination.Length;
                        }
                        paths.Add(output);
                    }
                    catch (Exception error)
                    {
                        captureError = error;
                        transfer.Cancel();
                    }
                }
            };

            do
            {
                int pageCount = paths.Count;
                bool completed;
                try
                {
                    completed = transfer.Download();
                }
                catch (WiaException error)
                {
                    if (captureError != null)
                        throw captureError;
                    if (error.ErrorCode != WiaErrorCodes.PAPER_EMPTY)
                        throw;
                    break;
                }
                if (captureError != null)
                    throw captureError;
                if (!completed)
                    throw new InvalidOperationException("העברת התמונות מהסורק הופסקה.");
                if (legacy && paths.Count == pageCount)
                    throw new InvalidOperationException("מצב התאימות לא קיבל תמונות מהמזין.");
                // WIA 1.0 feeds one image batch per transfer and signals the end with PAPER_EMPTY.
            } while (legacy);
        }

        return paths.ToArray();
    }
}
