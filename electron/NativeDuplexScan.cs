using System;
using System.Collections.Generic;
using System.IO;
using NAPS2.Wia;

public static class NativeDuplexScan
{
    public static string[] Capture(string deviceId, string directory, int maxPages)
    {
        using (var manager = new WiaDeviceManager(WiaVersion.Wia20))
        using (var device = manager.FindDevice(deviceId))
        {
            var items = device.GetSubItems();
            try
            {
                WiaItem feeder = FindFeeder(items);
                if (feeder == null)
                    throw new InvalidOperationException("The WIA 2.0 driver did not expose a duplex feeder.");

                var handling = feeder.Properties.GetOrNull(WiaPropertyId.IPS_DOCUMENT_HANDLING_SELECT);
                var pages = feeder.Properties.GetOrNull(WiaPropertyId.IPS_PAGES);
                if (handling == null || pages == null)
                    throw new InvalidOperationException("The feeder did not expose duplex and page-count controls.");

                handling.Value = WiaPropertyValue.DUPLEX;
                if (((int)handling.Value & WiaPropertyValue.DUPLEX) == 0)
                    throw new InvalidOperationException("The driver did not enable duplex mode.");

                pages.Value = WiaPropertyValue.ALL_PAGES;
                return DownloadPages(feeder, directory, maxPages);
            }
            finally
            {
                foreach (var item in items)
                    item.Dispose();
            }
        }
    }

    private static WiaItem FindFeeder(IEnumerable<WiaItem> items)
    {
        WiaItem matchingProperties = null;
        int matches = 0;
        foreach (var item in items)
        {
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

    private static string[] DownloadPages(WiaItem feeder, string directory, int maxPages)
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
                            throw new InvalidOperationException("The feeder returned more than " + maxPages + " sides.");
                        if (source.Length <= 0 || source.Length > 512L * 1024 * 1024 - totalBytes)
                            throw new InvalidOperationException("The feeder returned empty or oversized image data.");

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

            bool completed;
            try
            {
                completed = transfer.Download();
            }
            catch (WiaException error)
            {
                if (captureError != null)
                    throw captureError;
                if (error.ErrorCode != WiaErrorCodes.PAPER_EMPTY || paths.Count == 0)
                    throw;
                completed = true;
            }
            if (captureError != null)
                throw captureError;
            if (!completed)
                throw new InvalidOperationException("The duplex transfer was cancelled.");
        }

        return paths.ToArray();
    }
}
