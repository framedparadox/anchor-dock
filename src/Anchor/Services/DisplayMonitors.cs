using System.Runtime.InteropServices;
using Anchor.Interop;
using Windows.Graphics;

namespace Anchor.Services;

/// <summary>
/// One area of the desktop, as Windows reports it right now. Mirrored monitors share an area and
/// so are one of these, with a device path each.
/// </summary>
/// <param name="DevicePaths">Stable identifiers of the monitor(s) showing this area. Empty when
/// Windows would not say, in which case placement falls back to coordinates.</param>
/// <param name="Bounds">The whole monitor, in physical pixels.</param>
/// <param name="WorkArea">The part of it not covered by the taskbar.</param>
/// <param name="Scale">Physical pixels per DIP: 1.25 at 125% scaling.</param>
public sealed record MonitorInfo(
    IReadOnlyList<string> DevicePaths, RectInt32 Bounds, RectInt32 WorkArea, double Scale, bool IsPrimary);

/// <summary>
/// Reads the current monitors from Windows for <see cref="DockPlacement"/>. Always queried fresh:
/// a cached answer going stale is exactly what left docks stranded after a display change.
/// </summary>
public static class DisplayMonitors
{
    /// <summary>Every active monitor. Empty only if Windows reports none (mid display change, or
    /// a session with no display), and then there is nowhere to place a dock.</summary>
    public static IReadOnlyList<MonitorInfo> Query()
    {
        var paths = DevicePathsByGdiName();
        var monitors = new List<MonitorInfo>();

        // The callback runs synchronously inside the call, so the delegate needs no rooting.
        NativeMethods.EnumDisplayMonitors(nint.Zero, nint.Zero, (handle, _, _, _) =>
        {
            var info = new NativeMethods.MONITORINFOEX
            {
                cbSize = (uint)Marshal.SizeOf<NativeMethods.MONITORINFOEX>(),
            };
            if (!NativeMethods.GetMonitorInfo(handle, ref info))
                return true; // went away mid-enumeration; the others still count

            double scale = NativeMethods.GetDpiForMonitor(
                handle, NativeMethods.MDT_EFFECTIVE_DPI, out var dpi, out _) == 0 && dpi > 0
                ? dpi / 96.0
                : 1;

            monitors.Add(new MonitorInfo(
                paths.TryGetValue(info.szDevice, out var found) ? found : Array.Empty<string>(),
                ToRect(info.rcMonitor), ToRect(info.rcWork), scale,
                (info.dwFlags & NativeMethods.MONITORINFOF_PRIMARY) != 0));
            return true;
        }, nint.Zero);

        return monitors;
    }

    private static RectInt32 ToRect(NativeMethods.RECT r) =>
        new(r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top);

    /// <summary>
    /// Maps each <c>\\.\DISPLAYn</c> name to the device paths of the monitors showing it. The
    /// names are only a join key within one query — Windows reassigns them between layouts — so
    /// they are never saved. Empty on failure, which costs identity but not placement.
    /// </summary>
    private static Dictionary<string, List<string>> DevicePathsByGdiName()
    {
        var result = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);

        // The configuration can grow between sizing the buffers and filling them, which is
        // likeliest at the very moment this is called: while displays are changing.
        for (int attempt = 0; attempt < 3; attempt++)
        {
            int error = NativeMethods.GetDisplayConfigBufferSizes(
                NativeMethods.QDC_ONLY_ACTIVE_PATHS, out var pathCount, out var modeCount);
            if (error != 0)
            {
                Diag.Log($"DisplayMonitors: GetDisplayConfigBufferSizes failed ({error})");
                return result;
            }

            var paths = new NativeMethods.DISPLAYCONFIG_PATH_INFO[pathCount];
            var modes = new NativeMethods.DISPLAYCONFIG_MODE_INFO[modeCount];
            error = NativeMethods.QueryDisplayConfig(
                NativeMethods.QDC_ONLY_ACTIVE_PATHS, ref pathCount, paths, ref modeCount, modes, nint.Zero);
            if (error == NativeMethods.ERROR_INSUFFICIENT_BUFFER)
                continue;
            if (error != 0)
            {
                Diag.Log($"DisplayMonitors: QueryDisplayConfig failed ({error})");
                return result;
            }

            for (int i = 0; i < pathCount; i++)
                AddPath(result, paths[i]);
            return result;
        }
        return result;
    }

    private static void AddPath(
        Dictionary<string, List<string>> result, NativeMethods.DISPLAYCONFIG_PATH_INFO path)
    {
        var source = new NativeMethods.DISPLAYCONFIG_SOURCE_DEVICE_NAME();
        source.Header.Type = NativeMethods.DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
        source.Header.Size = (uint)Marshal.SizeOf<NativeMethods.DISPLAYCONFIG_SOURCE_DEVICE_NAME>();
        source.Header.Device = path.Source;

        var target = new NativeMethods.DISPLAYCONFIG_TARGET_DEVICE_NAME();
        target.Header.Type = NativeMethods.DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
        target.Header.Size = (uint)Marshal.SizeOf<NativeMethods.DISPLAYCONFIG_TARGET_DEVICE_NAME>();
        target.Header.Device = path.Target;

        if (NativeMethods.DisplayConfigGetDeviceInfo(ref source) != 0 ||
            NativeMethods.DisplayConfigGetDeviceInfo(ref target) != 0 ||
            string.IsNullOrEmpty(source.GdiDeviceName) ||
            string.IsNullOrEmpty(target.MonitorDevicePath))
            return;

        if (!result.TryGetValue(source.GdiDeviceName, out var list))
            result[source.GdiDeviceName] = list = new List<string>();
        list.Add(target.MonitorDevicePath);
    }
}
