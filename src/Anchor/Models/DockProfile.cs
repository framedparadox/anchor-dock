namespace Anchor.Models;

/// <summary>
/// One dock strip: its items and everything about where and how it sits on screen.
/// <para>
/// Anchor can run several of these at once — one per monitor, or several on one — each with its
/// own items, edge and auto-hide behavior. Settings that belong to the <em>app</em> rather than
/// to a strip (theme, language, the global shortcut, start-with-Windows) stay on
/// <see cref="DockConfig"/>, so changing them changes them everywhere at once.
/// </para>
/// <para>
/// Which monitor it belongs to is <see cref="Monitor"/>. Coordinates alone are not enough: when a
/// monitor is added, removed or rearranged, Windows re-numbers the desktop, and the same
/// <see cref="FreeX"/>/<see cref="FreeY"/> can then name a spot on a different monitor or on none.
/// They remain the exact position on that monitor, and all there is in a config written before
/// <see cref="Monitor"/> existed. <c>Services/DockPlacement.cs</c> is the only thing that should
/// turn these into a rectangle, or write them.
/// </para>
/// </summary>
public sealed class DockProfile
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");

    /// <summary>
    /// What this dock is called in Settings and in the tray menu. Empty means "unnamed", which
    /// the UI renders as a generated label ("Dock 1") rather than a blank row.
    /// </summary>
    public string Name { get; set; } = string.Empty;

    public List<DockItem> Items { get; set; } = new();

    /// <summary>
    /// When true the dock is snapped flush to <see cref="Edge"/>. If <see cref="AutoHide"/> is
    /// also on it slides behind that edge and reveals on cursor approach; otherwise it stays
    /// pinned flush and fully visible. When false the dock floats freely at (<see cref="FreeX"/>,
    /// <see cref="FreeY"/>).
    /// </summary>
    public bool Snapped { get; set; }

    public DockEdge Edge { get; set; } = DockEdge.Bottom;

    /// <summary>
    /// The dock's last top-left position in physical pixels. Kept up to date whether snapped or
    /// floating: when floating it is the free position; when snapped it records where the user
    /// dropped the dock so it re-appears at that spot (and on that monitor) rather than snapping
    /// back to the screen centre. Null only before the dock has ever been placed.
    /// </summary>
    public int? FreeX { get; set; }
    public int? FreeY { get; set; }

    /// <summary>
    /// The monitor <see cref="FreeX"/>/<see cref="FreeY"/> were recorded on. Null for a dock that
    /// has never been placed, and in configs from before 1.2.7 — those fall back to whichever
    /// monitor the coordinates land on, which is then recorded here. Otherwise written only when
    /// the user places the dock, never when it is moved to cope with a display change, so a dock
    /// can return to its monitor.
    /// </summary>
    public DockMonitorAnchor? Monitor { get; set; }

    /// <summary>When snapped, hide the dock behind the edge and reveal on hover.</summary>
    public bool AutoHide { get; set; } = true;

    /// <summary>
    /// Keep the dock above other windows while it is <b>floating</b> (not snapped). When snapped
    /// the dock is always topmost regardless, so the auto-hide reveal works over other windows.
    /// </summary>
    public bool AlwaysOnTop { get; set; } = true;

    /// <summary>
    /// When the dock is snapped to the <b>left or right</b> edge, arrange its icons vertically
    /// instead of horizontally. Top/bottom snapping and floating always stay horizontal. Off by
    /// default (the dock is horizontal everywhere).
    /// </summary>
    public bool VerticalWhenSideSnapped { get; set; }
}

/// <summary>
/// The monitor a dock was placed on, and where on it — enough to find the same spot again after
/// the monitor has moved on the desktop, changed resolution or scaling, or gone away and come back.
/// </summary>
public sealed class DockMonitorAnchor
{
    /// <summary>
    /// The monitor's device paths (<c>\\?\DISPLAY#…</c>). Stable across layouts, unlike
    /// <c>\\.\DISPLAY1</c>-style names, which Windows reassigns. Several when monitors were
    /// mirrored: they share one area of the desktop, and any one of them identifies it.
    /// </summary>
    public List<string>? DevicePaths { get; set; }

    /// <summary>The monitor's work area (physical pixels) and scale when the dock was placed.
    /// While these still hold, the dock goes back to the exact pixel.</summary>
    public int WorkX { get; set; }
    public int WorkY { get; set; }
    public int WorkWidth { get; set; }
    public int WorkHeight { get; set; }
    public double Scale { get; set; } = 1;

    /// <summary>
    /// Where the dock sat as a fraction (0–1) of the room it had to move in: 0 is against the
    /// left/top, 1 against the right/bottom. Used when the work area's size or scale has changed.
    /// </summary>
    public double RelativeX { get; set; } = 0.5;
    public double RelativeY { get; set; } = 0.5;
}
