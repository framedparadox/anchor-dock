using Anchor.Models;
using Windows.Graphics;

namespace Anchor.Services;

/// <summary>Where a dock belongs on the current monitors. All rectangles are physical pixels.</summary>
/// <param name="Shown">The dock's window when fully in view.</param>
/// <param name="Monitor">The monitor it is on: it shows within the work area and hides against
/// the full bounds.</param>
/// <param name="EdgeHasNeighbor">Snapped to an edge with another monitor beyond it, so a hidden
/// dock must be clipped to its own monitor, or it would show on that one.</param>
/// <param name="IsFallback">Its own monitor is not connected; this is a stand-in position. The
/// saved placement must be left alone so the dock can go back.</param>
public sealed record DockPlacementResult(
    RectInt32 Shown, MonitorInfo Monitor, bool EdgeHasNeighbor, bool IsFallback);

/// <summary>
/// The rules for where a dock goes: a saved placement and the current monitors in, a rectangle
/// out. Pure — it reads nothing from Windows and keeps nothing — so every display change can be
/// covered by a unit test. <see cref="DisplayMonitors"/> supplies the monitors.
/// <para>
/// <see cref="Resolve"/> never changes the profile. Only the methods that record a decision the
/// user made (<see cref="Capture"/>, <see cref="PlaceOnMonitor"/>, <see cref="Clear"/>) write to
/// it, plus <see cref="TryAdoptMonitor"/>, which fills in a monitor that isn't
/// identified yet.
/// </para>
/// </summary>
public static class DockPlacement
{
    /// <summary>Gap under a dock that has never been placed, in DIPs.</summary>
    private const double DefaultMargin = 8;

    /// <summary>
    /// Works out where the dock goes now. Null only when there are no monitors at all.
    /// </summary>
    /// <param name="dipWidth">The dock's size in DIPs; the target monitor's scale is applied here.</param>
    /// <param name="windowCenter">Where the window is at present, used only for a dock that has
    /// never been placed so that it stays on the monitor it is already on.</param>
    public static DockPlacementResult? Resolve(
        DockProfile profile, IReadOnlyList<MonitorInfo> monitors,
        double dipWidth, double dipHeight, PointInt32? windowCenter = null)
    {
        if (FindMonitor(profile, monitors, dipWidth, dipHeight, windowCenter) is not var (monitor, isFallback))
            return null;

        int w = (int)Math.Ceiling(dipWidth * monitor.Scale);
        int h = (int)Math.Ceiling(dipHeight * monitor.Scale);
        var work = monitor.WorkArea;

        int x, y;
        if (profile.FreeX is int freeX && profile.FreeY is int freeY)
        {
            (x, y) = SavedPosition(profile.Monitor, freeX, freeY, work, monitor.Scale, w, h);
        }
        else
        {
            // Never placed: bottom-centre with a small margin, or centred along a snapped edge.
            x = work.X + (work.Width - w) / 2;
            y = profile.Snapped
                ? work.Y + (work.Height - h) / 2
                : work.Y + work.Height - h - (int)Math.Round(DefaultMargin * monitor.Scale);
        }

        x = ClampInto(x, work.X, work.Width, w);
        y = ClampInto(y, work.Y, work.Height, h);

        if (profile.Snapped)
        {
            switch (profile.Edge)
            {
                case DockEdge.Top: y = work.Y; break;
                case DockEdge.Left: x = work.X; break;
                case DockEdge.Right: x = work.X + work.Width - w; break;
                default: y = work.Y + work.Height - h; break;
            }
        }

        var shown = new RectInt32(x, y, w, h);
        return new DockPlacementResult(
            shown, monitor,
            profile.Snapped && HasNeighbor(profile.Edge, shown, monitor.Bounds, monitors),
            isFallback);
    }

    /// <summary>
    /// Index into <paramref name="monitors"/> of the one the dock is on now, or -1 if there are
    /// none. For the monitor picker in Settings, which has no size to go on.
    /// </summary>
    public static int IndexOfMonitor(DockProfile profile, IReadOnlyList<MonitorInfo> monitors)
    {
        if (FindMonitor(profile, monitors, 0, 0, null) is not var (monitor, _))
            return -1;
        for (int i = 0; i < monitors.Count; i++)
            if (ReferenceEquals(monitors[i], monitor))
                return i;
        return -1;
    }

    /// <summary>
    /// Records where the user put the dock. <paramref name="rect"/> is its window; the monitor is
    /// the one showing most of it.
    /// </summary>
    public static void Capture(DockProfile profile, RectInt32 rect, IReadOnlyList<MonitorInfo> monitors)
    {
        profile.FreeX = rect.X;
        profile.FreeY = rect.Y;
        // With no monitors to match against, a stale anchor would contradict the new coordinates.
        profile.Monitor = MonitorShowing(rect, monitors) is { } monitor ? AnchorFor(monitor, rect) : null;
    }

    /// <summary>
    /// Points a dock at a monitor the user picked, roughly centred. The exact size isn't known
    /// until the window lays out, and <see cref="Resolve"/> clamps whatever doesn't fit.
    /// </summary>
    public static void PlaceOnMonitor(DockProfile profile, MonitorInfo monitor)
    {
        var work = monitor.WorkArea;
        profile.FreeX = work.X + work.Width / 2 - 180;
        profile.FreeY = work.Y + work.Height / 2 - 48;
        profile.Monitor = AnchorFor(monitor, null);
    }

    /// <summary>Forgets the placement, so the dock returns to the default position.</summary>
    public static void Clear(DockProfile profile)
    {
        profile.FreeX = null;
        profile.FreeY = null;
        profile.Monitor = null;
    }

    /// <summary>
    /// Fills in the monitor for a dock that doesn't have one identified, keeping its
    /// coordinates: a config that only has coordinates, a dock that was never placed, or one
    /// placed while Windows gave no device paths. Does nothing if the monitor is already
    /// identified, or if the placement is a stand-in because the dock's own monitor is missing:
    /// guessing then would lose it for good.
    /// </summary>
    /// <param name="placement">The result of <see cref="Resolve"/> for this dock.</param>
    /// <returns>True if the profile changed and should be saved.</returns>
    public static bool TryAdoptMonitor(DockProfile profile, DockPlacementResult placement)
    {
        if (placement.IsFallback || placement.Monitor.DevicePaths.Count == 0)
            return false;

        if (profile.Monitor is { } anchor)
        {
            if (anchor.DevicePaths is { Count: > 0 })
                return false;
            // The saved geometry is still what the coordinates were measured against.
            anchor.DevicePaths = placement.Monitor.DevicePaths.ToList();
            return true;
        }

        RectInt32? rect = profile.FreeX is int x && profile.FreeY is int y
            ? new RectInt32(x, y, placement.Shown.Width, placement.Shown.Height)
            : null;
        profile.Monitor = AnchorFor(placement.Monitor, rect);
        return true;
    }

    /// <summary>
    /// Whether the cursor is at the snapped edge, within the dock's span — what reveals a hidden
    /// dock. Confined to the dock's own monitor: "at or past the edge" alone also matches all of
    /// whatever monitor lies beyond, so the dock would run from a cursor that was nowhere near
    /// the edge and could not be clicked.
    /// </summary>
    public static bool IsAtRevealEdge(
        DockEdge edge, PointInt32 cursor, RectInt32 shown, RectInt32 bounds, int depth, int pad)
    {
        if (!Contains(bounds, cursor))
            return false;

        bool inX = cursor.X >= shown.X - pad && cursor.X <= shown.X + shown.Width + pad;
        bool inY = cursor.Y >= shown.Y - pad && cursor.Y <= shown.Y + shown.Height + pad;
        return edge switch
        {
            DockEdge.Top => inX && cursor.Y <= bounds.Y + depth,
            DockEdge.Left => inY && cursor.X <= bounds.X + depth,
            DockEdge.Right => inY && cursor.X >= bounds.X + bounds.Width - depth,
            _ => inX && cursor.Y >= bounds.Y + bounds.Height - depth,
        };
    }

    // ---- Edges shared with another monitor ----------------------------------

    /// <summary>How long the cursor must rest at a shared edge to reveal a hidden dock.</summary>
    public static readonly TimeSpan SharedEdgeDwell = TimeSpan.FromMilliseconds(200);

    /// <summary>
    /// Depth of the reveal strip in physical pixels. Deeper on a shared edge: the cursor does not
    /// stop there, it crosses into the next monitor, so it has nothing to rest against.
    /// </summary>
    public static int RevealDepth(bool sharedEdge) => sharedEdge ? 12 : 6;

    /// <summary>
    /// Whether a cursor that has been in the reveal strip for <paramref name="atEdgeFor"/> should
    /// reveal a hidden dock. Immediate at an outer edge; on a shared one a cursor that is only
    /// passing through must not.
    /// </summary>
    public static bool ShouldReveal(bool sharedEdge, TimeSpan atEdgeFor) =>
        !sharedEdge || atEdgeFor >= SharedEdgeDwell;

    /// <summary>
    /// The part of <paramref name="window"/> that lies on its monitor, relative to the window's
    /// own corner. Null when all of it does, so there is nothing to clip away.
    /// </summary>
    public static RectInt32? PartOnMonitor(RectInt32 window, RectInt32 bounds)
    {
        int left = Math.Max(window.X, bounds.X);
        int top = Math.Max(window.Y, bounds.Y);
        int width = Math.Max(0, Math.Min(window.X + window.Width, bounds.X + bounds.Width) - left);
        int height = Math.Max(0, Math.Min(window.Y + window.Height, bounds.Y + bounds.Height) - top);
        return width == window.Width && height == window.Height
            ? null
            : new RectInt32(left - window.X, top - window.Y, width, height);
    }

    // ---- Which monitor ------------------------------------------------------

    private static (MonitorInfo Monitor, bool IsFallback)? FindMonitor(
        DockProfile profile, IReadOnlyList<MonitorInfo> monitors,
        double dipWidth, double dipHeight, PointInt32? windowCenter)
    {
        if (monitors.Count == 0)
            return null;

        var primary = monitors.FirstOrDefault(m => m.IsPrimary) ?? monitors[0];

        // A match on identity decides. "Not found" means disconnected only when Windows named
        // every monitor this time; otherwise it may be one of the unnamed, so go by coordinates.
        if (profile.Monitor?.DevicePaths is { Count: > 0 } saved)
        {
            if (BestMatch(saved, profile, monitors) is { } match)
                return (match, false);
            if (monitors.All(m => m.DevicePaths.Count > 0))
                return (primary, true);
        }

        if (profile.FreeX is int x && profile.FreeY is int y)
        {
            // The centre rather than the corner: a dock dropped slightly past a left or top edge
            // has its corner on the monitor next door.
            double scale = Nearest(new PointInt32(x, y), monitors).Scale;
            var center = new PointInt32(x + (int)(dipWidth * scale / 2), y + (int)(dipHeight * scale / 2));
            var nearest = Nearest(center, monitors);
            return (nearest, !Contains(nearest.Bounds, center));
        }

        return (windowCenter is { } c ? Nearest(c, monitors) : primary, false);
    }

    /// <summary>
    /// The connected monitor the saved paths name. More than one can match: monitors that were
    /// mirrored when the dock was placed and have since been separated. Then the one sharing the
    /// most paths wins, then the one still at the saved spot, then the primary.
    /// </summary>
    private static MonitorInfo? BestMatch(
        List<string> saved, DockProfile profile, IReadOnlyList<MonitorInfo> monitors)
    {
        var spot = new PointInt32(profile.FreeX ?? 0, profile.FreeY ?? 0);
        return monitors
            .Select(m => (Monitor: m, Shared: m.DevicePaths.Count(
                p => saved.Contains(p, StringComparer.OrdinalIgnoreCase))))
            .Where(c => c.Shared > 0)
            .OrderByDescending(c => c.Shared)
            .ThenByDescending(c => Contains(c.Monitor.Bounds, spot))
            .ThenByDescending(c => c.Monitor.IsPrimary)
            .Select(c => c.Monitor)
            .FirstOrDefault();
    }

    /// <summary>The monitor showing most of <paramref name="rect"/>, or the nearest if it is on
    /// none of them. Null only when there are no monitors.</summary>
    public static MonitorInfo? MonitorShowing(RectInt32 rect, IReadOnlyList<MonitorInfo> monitors)
    {
        if (monitors.Count == 0)
            return null;
        var best = monitors.MaxBy(m => Overlap(m.Bounds, rect))!;
        return Overlap(best.Bounds, rect) > 0
            ? best
            : Nearest(new PointInt32(rect.X + rect.Width / 2, rect.Y + rect.Height / 2), monitors);
    }

    private static MonitorInfo Nearest(PointInt32 p, IReadOnlyList<MonitorInfo> monitors) =>
        monitors.MinBy(m => DistanceSquared(m.Bounds, p))!;

    // ---- Where on it --------------------------------------------------------

    private static (int X, int Y) SavedPosition(
        DockMonitorAnchor? anchor, int freeX, int freeY, RectInt32 work, double scale, int w, int h)
    {
        if (anchor is null)
            return (freeX, freeY);

        // Same size and scale: the same pixel, moved with the monitor. Preferred to the fraction
        // because it holds the dock's corner still as items are added and it changes size.
        if (anchor.WorkWidth == work.Width && anchor.WorkHeight == work.Height &&
            Math.Abs(anchor.Scale - scale) < 0.001)
            return (work.X + (freeX - anchor.WorkX), work.Y + (freeY - anchor.WorkY));

        return (
            work.X + (int)Math.Round((work.Width - w) * Math.Clamp(anchor.RelativeX, 0, 1)),
            work.Y + (int)Math.Round((work.Height - h) * Math.Clamp(anchor.RelativeY, 0, 1)));
    }

    private static DockMonitorAnchor AnchorFor(MonitorInfo monitor, RectInt32? rect) => new()
    {
        DevicePaths = monitor.DevicePaths.ToList(),
        WorkX = monitor.WorkArea.X,
        WorkY = monitor.WorkArea.Y,
        WorkWidth = monitor.WorkArea.Width,
        WorkHeight = monitor.WorkArea.Height,
        Scale = monitor.Scale,
        RelativeX = rect is { } r ? Fraction(r.X, r.Width, monitor.WorkArea.X, monitor.WorkArea.Width) : 0.5,
        RelativeY = rect is { } s ? Fraction(s.Y, s.Height, monitor.WorkArea.Y, monitor.WorkArea.Height) : 0.5,
    };

    private static double Fraction(int position, int size, int start, int length) =>
        length > size ? Math.Clamp((position - start) / (double)(length - size), 0, 1) : 0.5;

    /// <summary>Keeps a span on screen; one too long to fit starts at the near side.</summary>
    private static int ClampInto(int position, int start, int length, int size) =>
        Math.Clamp(position, start, start + Math.Max(0, length - size));

    /// <summary>Whether any monitor lies where a hidden dock would slide to: the whole of that
    /// area, not only the point beyond the dock's middle, as a monitor can share part of an edge.
    /// </summary>
    private static bool HasNeighbor(
        DockEdge edge, RectInt32 shown, RectInt32 bounds, IReadOnlyList<MonitorInfo> monitors)
    {
        var beyond = edge switch
        {
            DockEdge.Top => new RectInt32(shown.X, bounds.Y - shown.Height, shown.Width, shown.Height),
            DockEdge.Left => new RectInt32(bounds.X - shown.Width, shown.Y, shown.Width, shown.Height),
            DockEdge.Right => new RectInt32(bounds.X + bounds.Width, shown.Y, shown.Width, shown.Height),
            _ => new RectInt32(shown.X, bounds.Y + bounds.Height, shown.Width, shown.Height),
        };
        return monitors.Any(m => Overlap(m.Bounds, beyond) > 0);
    }

    // ---- Geometry -----------------------------------------------------------

    private static bool Contains(RectInt32 r, PointInt32 p) =>
        p.X >= r.X && p.X < r.X + r.Width && p.Y >= r.Y && p.Y < r.Y + r.Height;

    private static long Overlap(RectInt32 a, RectInt32 b)
    {
        long w = Math.Min(a.X + a.Width, b.X + b.Width) - Math.Max(a.X, b.X);
        long h = Math.Min(a.Y + a.Height, b.Y + b.Height) - Math.Max(a.Y, b.Y);
        return w > 0 && h > 0 ? w * h : 0;
    }

    private static long DistanceSquared(RectInt32 r, PointInt32 p)
    {
        long dx = p.X - Math.Clamp(p.X, r.X, r.X + Math.Max(0, r.Width - 1));
        long dy = p.Y - Math.Clamp(p.Y, r.Y, r.Y + Math.Max(0, r.Height - 1));
        return dx * dx + dy * dy;
    }
}
