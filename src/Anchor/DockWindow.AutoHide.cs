using System.Runtime.InteropServices;
using Anchor.Interop;
using Anchor.Models;
using Anchor.Services;
using Microsoft.UI.Dispatching;

using Microsoft.UI.Xaml;
using Windows.Graphics;

namespace Anchor;

/// <summary>
/// Snap + auto-hide behavior. When the dock is snapped to an edge (and auto-hide is on) it
/// slides off that edge leaving a thin peek plus a rounded "notch" handle, and reveals when the
/// cursor reaches the edge within the dock's span. Works for all four edges. Partial of
/// <see cref="DockWindow"/>.
/// </summary>
public sealed partial class DockWindow
{
    private DispatcherQueueTimer? _pollTimer;
    private DispatcherQueueTimer? _slideTimer;
    private bool _autoHideStarted;
    private bool _revealed = true;
    private double _currentCoord;
    private int _targetCoord;
    private DateTime _lastInside = DateTime.MinValue;

    // While the clock is before this instant the dock refuses to hide. Set when it lands on an
    // edge so it can settle in full view first (see ArmSettleDelay).
    private DateTime _suppressHideUntil = DateTime.MinValue;

    private const int Peek = 6;      // px of the dock left visible when hidden (the notch band)
    private const int EdgePad = 24;  // slack around the dock's span
    private static readonly TimeSpan HideDelay = TimeSpan.FromMilliseconds(600);

    // Grace period after the dock is placed on an edge before auto-hide may take it. Longer than
    // HideDelay so that dropping the dock at an edge reads as "it settles, then tucks away".
    private static readonly TimeSpan SettleDelay = TimeSpan.FromMilliseconds(1200);

    // ===== Hidden-state "notch" handle size (DIPs) — change these to resize the notch. =====
    // NotchLength runs ALONG the snapped edge (its long side); NotchThickness is the short side.
    private const double NotchLength = 62;         // was 64 — the notch "width" on a top/bottom edge
    private const double NotchLengthVertical = 40; // long side when snapped to the left/right edge
    private const double NotchThickness = 10;      // the tab's short side (into the screen)

    // Whether snapped edges actually hide (vs. staying pinned flush and visible).
    private bool AutoHideEnabled => _profile.Snapped && _profile.AutoHide;

    // True when another monitor sits beyond the snapped edge (an interior / shared edge). There
    // the window is clipped to its own monitor as it hides (see ClipToMonitor). Set on each
    // relayout, from the placement, so it costs nothing per poll tick.
    private bool _edgeHasNeighbor;

    private bool CanHide => AutoHideEnabled;

    // Since when the cursor has been in the reveal strip of a hidden dock.
    private DateTime? _atEdgeSince;

    // True while something is keeping the dock out — a drag, an open menu or fly-out, an editor
    // window. A relayout in the meantime must not restart the poll that would slide it away.
    private bool _autoHideHeld;

    // The dock hides along Y for top/bottom, along X for left/right.
    private bool HideIsVertical => _profile.Edge is DockEdge.Bottom or DockEdge.Top;

    private int ShownCoord => HideIsVertical ? _shownRect.Y : _shownRect.X;

    // The dock hides against the OUTER (physical screen) edge, not the work-area edge, so a
    // bottom-snapped dock slides all the way down behind the taskbar and the notch peeks out
    // over it. (For edges with no taskbar the outer and work edges coincide.)
    private int HiddenCoord => _profile.Edge switch
    {
        DockEdge.Bottom => _outer.Y + _outer.Height - Peek,
        DockEdge.Top => _outer.Y - _shownRect.Height + Peek,
        DockEdge.Left => _outer.X - _shownRect.Width + Peek,
        DockEdge.Right => _outer.X + _outer.Width - Peek,
        _ => _shownRect.Y,
    };

    /// <summary>Where the window should be when nothing is moving it: in view, or tucked away.</summary>
    private RectInt32 RestingRect
    {
        get
        {
            var rect = _shownRect;
            if (!CanHide || _revealed)
                return rect;
            if (HideIsVertical)
                rect.Y = HiddenCoord;
            else
                rect.X = HiddenCoord;
            return rect;
        }
    }

    private bool IsSliding => _slideTimer?.IsRunning == true;

    /// <summary>Stops a slide where it is. Its start and target are coordinates of the layout it
    /// began in, so it must not run on into a new one.</summary>
    private void StopSlide() => _slideTimer?.Stop();

    private void MoveWindowCoord(int coord)
    {
        var to = HideIsVertical
            ? new PointInt32(_shownRect.X, coord)
            : new PointInt32(coord, _shownRect.Y);
        var part = _edgeHasNeighbor
            ? DockPlacement.PartOnMonitor(
                new RectInt32(to.X, to.Y, _shownRect.Width, _shownRect.Height), _outer)
            : null;

        // Whichever of the two leaves less on show goes first, so no frame lands next door:
        // sliding away, clip then move; coming back, move then unclip.
        bool clipFirst = part is { } next && Area(next) < VisibleArea();
        if (clipFirst)
            ClipToMonitor(part);
        _appWindow.Move(to);
        if (!clipFirst)
            ClipToMonitor(part);
    }

    // ---- Clipping at a shared edge ----------------------------------------
    //
    // Hiding moves the window past the edge of its monitor. On an outer edge that is off-screen;
    // on a shared one it is the next monitor, so there the window is cut down to the part still
    // on its own. A window region does that to drawing and clicks alike.

    // The region on the window now; null when it has none.
    private RectInt32? _clip;

    private static long Area(RectInt32 r) => (long)r.Width * r.Height;

    private long VisibleArea() =>
        _clip is { } clip ? Area(clip) : (long)_shownRect.Width * _shownRect.Height;

    private void ClipToMonitor(RectInt32? part)
    {
        if (part == _clip)
            return;
        if (part is not null)
            EnsureDpiGuard();

        nint region = part is { } p ? CreateClipRegion(p) : 0;
        if (NativeMethods.SetWindowRgn(_hwnd, region, true) == 0)
        {
            // Windows owns the region only if it took it.
            if (region != 0)
                NativeMethods.DeleteObject(region);
            Diag.Log("ClipToMonitor: SetWindowRgn failed");
            return;
        }

        bool wasClipped = _clip is not null;
        _clip = part;
        // DWM draws the rounded frame and its shadow outside the region, onto the next monitor,
        // unless rounding is off.
        if (wasClipped != (part is not null))
            ApplyWindowCorners();
    }

    // A dock hidden behind a shared edge lies mostly over the neighbouring monitor, so Windows
    // counts it as that monitor's window. If the scaling there differs it sends WM_DPICHANGED,
    // which would resize and re-lay out a dock that has not left its own monitor. So the message
    // goes no further while the window is clipped, except when the dock is being placed: there a
    // change of scaling is real and the content has to follow it.
    private bool _placing;
    private NativeMethods.SubclassProc? _dpiGuard; // rooted: Windows holds only the pointer

    private void EnsureDpiGuard()
    {
        if (_dpiGuard is not null)
            return;
        _dpiGuard = (hwnd, msg, wParam, lParam, _, _) =>
            msg == NativeMethods.WM_DPICHANGED && _clip is not null && !_placing
                ? 0
                : NativeMethods.DefSubclassProc(hwnd, msg, wParam, lParam);
        if (!NativeMethods.SetWindowSubclass(
                _hwnd, Marshal.GetFunctionPointerForDelegate(_dpiGuard), 1, 0))
            Diag.Log("EnsureDpiGuard: SetWindowSubclass failed");
    }

    // The radius of the rounded window DWM draws, which the region has to stand in for.
    private const int CornerRadiusDip = 8;

    /// <summary>
    /// The rounded window, cut down to <paramref name="part"/>. That is what an outer edge shows:
    /// round corners on the side facing the desktop, a straight cut along the screen edge.
    /// </summary>
    private nint CreateClipRegion(RectInt32 part)
    {
        int diameter = (int)Math.Round(2 * CornerRadiusDip * (_placement?.Monitor.Scale ?? 1));
        nint region = NativeMethods.CreateRectRgn(
            part.X, part.Y, part.X + part.Width, part.Y + part.Height);
        // A rounded region stops one pixel short of the right and bottom it is given.
        nint window = NativeMethods.CreateRoundRectRgn(
            0, 0, _shownRect.Width + 1, _shownRect.Height + 1, diameter, diameter);
        NativeMethods.CombineRgn(region, region, window, NativeMethods.RGN_AND);
        NativeMethods.DeleteObject(window);
        return region;
    }

    private void ApplyWindowCorners()
    {
        if (_clip is null)
            WindowChrome.EnsureRoundedCorners(_hwnd, small: false);
        else
            WindowChrome.SetSquareCorners(_hwnd);
    }

    // Called after every reposition (from UpdateSizeAndPosition).
    partial void OnRelayoutApplied()
    {
        _currentCoord = ShownCoord;
        if (CanHide)
        {
            if (!_autoHideHeld)
                EnsureStarted();
            if (!_revealed)
            {
                _currentCoord = HiddenCoord;
                MoveWindowCoord(HiddenCoord); // keep it tucked away after a size/edge change
            }
        }
        else if (_autoHideStarted)
        {
            // Auto-hide off: pin the dock flush & visible.
            Stop();
        }
        UpdateNotch();
    }

    // Called when snap state changes (drag-drop, menu, settings).
    partial void ApplyAutoHide()
    {
        _autoHideHeld = false;
        if (CanHide)
        {
            EnsureStarted();
            // Let the dock settle at its new edge in full view rather than slamming it shut.
            // Hiding immediately here would fight the cursor that is still parked at the edge
            // from the drag that placed it: the very next poll tick sees the hot zone and
            // re-reveals, giving a hide/show/hide flicker. Arming the grace period instead lets
            // the dock land, then tuck away once — smoothly — after the cursor leaves.
            ArmSettleDelay();
        }
        else
        {
            // Not hiding: fully stop the controller and pin the dock flush/visible.
            Stop();
        }
    }

    /// <summary>
    /// Holds the dock revealed and blocks auto-hide for <see cref="SettleDelay"/>. After that the
    /// normal poll rules resume, so it hides once the cursor has also been away for
    /// <see cref="HideDelay"/>.
    /// </summary>
    private void ArmSettleDelay()
    {
        var now = DateTime.UtcNow;
        _lastInside = now;
        _suppressHideUntil = now + SettleDelay;
        if (!_revealed)
            SetRevealed(true); // slides back out if a hide was already under way
        else
            UpdateNotch();
    }

    /// <summary>
    /// Pulls the dock fully into view right now — used when it is summoned from the tray or by
    /// the global shortcut. If it can auto-hide it slides back out and gets the usual settle
    /// grace period (so it doesn't tuck away again the instant the cursor is elsewhere);
    /// otherwise it is simply snapped back to its shown position.
    /// </summary>
    partial void RevealNow()
    {
        // Summoning the dock is what a user does when it is nowhere to be seen, so never trust
        // that it is where it was last put.
        RecoverPlacement();
        _autoHideHeld = false;
        if (CanHide)
        {
            EnsureStarted();
            ArmSettleDelay();
        }
        else
        {
            _currentCoord = ShownCoord;
            MoveWindowCoord(ShownCoord);
        }
    }

    partial void PauseAutoHideForDrag()
    {
        _autoHideHeld = true;
        _pollTimer?.Stop();
        _slideTimer?.Stop();
        _atEdgeSince = null;
        // Held while tucked behind a shared edge: bring it back properly, which also unclips it.
        if (_clip is not null)
        {
            _currentCoord = ShownCoord;
            MoveWindowCoord(ShownCoord);
        }
        _revealed = true; // don't fight the drag
        UpdateNotch();
    }

    // Re-arm auto-hide after an in-place interaction (e.g. an item reorder) without slamming
    // the dock shut immediately: keep it revealed for the usual grace period, then it hides.
    partial void ResumeAutoHideAfterDrag()
    {
        _autoHideHeld = false;
        if (!CanHide)
            return;
        EnsureStarted();
        ArmSettleDelay();
    }

    private void EnsureStarted()
    {
        if (_autoHideStarted && _pollTimer is not null)
        {
            _pollTimer.Start();
            return;
        }
        _autoHideStarted = true;

        _pollTimer ??= DispatcherQueue.CreateTimer();
        _pollTimer.Interval = TimeSpan.FromMilliseconds(100);
        _pollTimer.Tick -= OnPollTick;
        _pollTimer.Tick += OnPollTick;
        _pollTimer.Start();
    }

    private void OnPollTick(DispatcherQueueTimer sender, object args) => PollCursor();

    private void Stop()
    {
        _autoHideStarted = false;
        _pollTimer?.Stop();
        _pollTimer = null;
        _slideTimer?.Stop();
        _slideTimer = null;
        _revealed = true;
        MoveWindowCoord(ShownCoord); // snap fully back into view
        UpdateNotch();
    }

    private void PollCursor()
    {
        if (!CanHide)
            return;
        if (!NativeMethods.GetCursorPos(out var p))
            return;

        int l = _shownRect.X - EdgePad;
        int r = _shownRect.X + _shownRect.Width + EdgePad;
        int t = _shownRect.Y - EdgePad;
        int b = _shownRect.Y + _shownRect.Height + EdgePad;
        bool inX = p.X >= l && p.X <= r;
        bool inY = p.Y >= t && p.Y <= b;

        // Reveal from the physical screen edge (so moving the cursor onto the notch over the
        // taskbar reveals the dock), matching where it hides.
        bool atHotZone = DockPlacement.IsAtRevealEdge(
            _profile.Edge, new PointInt32(p.X, p.Y), _shownRect, _outer,
            DockPlacement.RevealDepth(_edgeHasNeighbor), EdgePad);

        bool overDock = inX && inY;

        var now = DateTime.UtcNow;
        _atEdgeSince = atHotZone ? _atEdgeSince ?? now : null;
        // Revealed, the strip simply keeps it out; hidden, a shared edge wants the cursor to rest.
        bool edgeReveals = _atEdgeSince is { } since &&
                           (_revealed || DockPlacement.ShouldReveal(_edgeHasNeighbor, now - since));
        if (edgeReveals || (overDock && _revealed))
        {
            _lastInside = now;
            if (!_revealed)
                SetRevealed(true);
        }
        else if (_revealed && now - _lastInside > HideDelay && now >= _suppressHideUntil)
        {
            SetRevealed(false);
        }
    }

    private void SetRevealed(bool reveal)
    {
        _revealed = reveal;
        _targetCoord = reveal ? ShownCoord : HiddenCoord;
        // Re-assert top-most in both directions: when hidden at the bottom the dock sits behind
        // the taskbar, and its notch must stay above the (also top-most) taskbar to be visible.
        WindowChrome.EnsureTopmost(_hwnd);
        UpdateNotch();

        // Honor the system "show animations" accessibility setting: when animations are off
        // (reduced motion), jump straight to the target instead of the slide.
        if (ReducedMotion)
        {
            _currentCoord = _targetCoord;
            MoveWindowCoord(_targetCoord);
            return;
        }
        StartSlide();
    }

    /// <summary>
    /// Positions and shows the hidden-state "notch" handle. It only appears when the dock is
    /// hidden, and is anchored to the edge of the window that stays on-screen (the side facing
    /// into the desktop) so it pokes out of the thin peek band.
    /// </summary>
    private void UpdateNotch()
    {
        if (Notch is null)
            return;

        bool show = CanHide && !_revealed;
        Notch.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
        if (!show)
            return;

        switch (_profile.Edge)
        {
            case DockEdge.Bottom: // window pushed down; visible band is at the TOP of the window
                Notch.HorizontalAlignment = HorizontalAlignment.Center;
                Notch.VerticalAlignment = VerticalAlignment.Top;
                Notch.Width = NotchLength; Notch.Height = NotchThickness;
                break;
            case DockEdge.Top:    // visible band at the BOTTOM of the window
                Notch.HorizontalAlignment = HorizontalAlignment.Center;
                Notch.VerticalAlignment = VerticalAlignment.Bottom;
                Notch.Width = NotchLength; Notch.Height = NotchThickness;
                break;
            case DockEdge.Left:   // visible band at the RIGHT of the window
                Notch.HorizontalAlignment = HorizontalAlignment.Right;
                Notch.VerticalAlignment = VerticalAlignment.Center;
                Notch.Width = NotchThickness; Notch.Height = NotchLengthVertical;
                break;
            case DockEdge.Right:  // visible band at the LEFT of the window
                Notch.HorizontalAlignment = HorizontalAlignment.Left;
                Notch.VerticalAlignment = VerticalAlignment.Center;
                Notch.Width = NotchThickness; Notch.Height = NotchLengthVertical;
                break;
        }
    }

    // Cached once: the reduced-motion preference rarely changes within a session. Guarded so
    // an unavailable setting simply leaves animations on.
    private bool? _reducedMotion;
    private bool ReducedMotion => _reducedMotion ??= ComputeReducedMotion();

    private static bool ComputeReducedMotion()
    {
        try { return !new Windows.UI.ViewManagement.UISettings().AnimationsEnabled; }
        catch { return false; }
    }

    // ---- The slide --------------------------------------------------------
    //
    // Driven by a timer rather than by a Composition animation, and that is a constraint rather
    // than a choice: hiding means moving the WINDOW off the screen edge, and Composition animates
    // content inside a window — it has no way to animate an HWND's position. Keeping the window
    // still and sliding its content instead would leave a full-size, invisible window sitting over
    // the screen edge swallowing every click aimed at what is behind it.
    //
    // What the timer does is time-based rather than per-frame proportional, which is the part that
    // actually shows: the old "move 28% of the remaining distance each tick" is a different
    // duration for every travel distance (a tall dock took visibly longer to hide than a short
    // one) and never quite arrives, so it ended on a snap. This runs a fixed duration through a
    // cubic ease-out and lands exactly on the target.

    private const double SlideDurationMs = 270;
    private DateTime _slideStart;
    private double _slideFrom;

    private void StartSlide()
    {
        _slideStart = DateTime.UtcNow;
        _slideFrom = _currentCoord;

        if (_slideTimer is null)
        {
            _slideTimer = DispatcherQueue.CreateTimer();
            // ~120Hz: fine enough that a high-refresh display doesn't show steps, and cheap —
            // each tick is one MoveWindow on a window a few hundred pixels across.
            _slideTimer.Interval = TimeSpan.FromMilliseconds(8);
            _slideTimer.Tick += (_, _) => SlideTick();
        }
        if (!_slideTimer.IsRunning)
            _slideTimer.Start();
    }

    private void SlideTick()
    {
        double progress = (DateTime.UtcNow - _slideStart).TotalMilliseconds / SlideDurationMs;
        if (progress >= 1)
        {
            _currentCoord = _targetCoord;
            MoveWindowCoord(_targetCoord);
            _slideTimer?.Stop();
            return;
        }

        // Quint ease-out: quick off the mark, settling smoothly into the edge.
        double eased = 1 - Math.Pow(1 - progress, 5);
        _currentCoord = _slideFrom + (_targetCoord - _slideFrom) * eased;
        MoveWindowCoord((int)Math.Round(_currentCoord));
    }
}
