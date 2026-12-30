using System.Text.Json;
using Anchor.Models;
using Anchor.Services;
using Windows.Graphics;
using Xunit;

namespace Anchor.Tests.Services;

/// <summary>
/// Where docks go when monitors change. The bug behind these: a dock snapped on an external
/// monitor was left at that monitor's old coordinates when the laptop lid opened, where it ran
/// from the cursor and could not be clicked.
/// </summary>
public class DockPlacementTests
{
    private const string Laptop = @"\\?\DISPLAY#BOE0B14#4&1&0&UID1#{x}";
    private const string External = @"\\?\DISPLAY#HPN354B#7&1&0&UID257#{x}";
    private const string Second = @"\\?\DISPLAY#HPN354B#7&1&0&UID256#{x}";
    private const double W = 200, H = 50;

    /// <summary>A monitor with a 48 DIP taskbar along the bottom.</summary>
    private static MonitorInfo Mon(
        string path, int x, int y, int width = 1920, int height = 1080, double scale = 1, bool primary = false) =>
        new(new[] { path }, new RectInt32(x, y, width, height),
            new RectInt32(x, y, width, height - (int)(48 * scale)), scale, primary);

    private static DockProfile Placed(
        RectInt32 at, IReadOnlyList<MonitorInfo> on, DockEdge? edge = null)
    {
        var profile = new DockProfile { Snapped = edge is not null, Edge = edge ?? DockEdge.Bottom };
        DockPlacement.Capture(profile, at, on);
        return profile;
    }

    private static DockPlacementResult Resolve(DockProfile profile, params MonitorInfo[] monitors) =>
        DockPlacement.Resolve(profile, monitors, W, H)!;

    private static string Snapshot(DockProfile profile) => JsonSerializer.Serialize(profile);

    // ---- The monitor moves on the desktop -----------------------------------

    [Theory]
    [InlineData(DockEdge.Right, 1720, 400, 3640, 400)]
    [InlineData(DockEdge.Left, 0, 400, 1920, 400)]
    [InlineData(DockEdge.Top, 700, 0, 2620, 0)]
    [InlineData(DockEdge.Bottom, 700, 982, 2620, 982)]
    public void Opening_the_lid_keeps_a_snapped_dock_on_its_monitor_and_edge(
        DockEdge edge, int x, int y, int expectedX, int expectedY)
    {
        var profile = Placed(new(x, y, 200, 50), new[] { Mon(External, 0, 0, primary: true) }, edge);

        var result = Resolve(profile, Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0));

        Assert.Equal(new RectInt32(expectedX, expectedY, 200, 50), result.Shown);
        Assert.Equal(1920, result.Monitor.Bounds.X);
        Assert.False(result.IsFallback);
    }

    [Fact]
    public void A_floating_dock_moves_with_its_monitor()
    {
        var profile = Placed(new(300, 200, 200, 50), new[] { Mon(External, 0, 0, primary: true) });

        var result = Resolve(profile, Mon(Laptop, 0, 0, primary: true), Mon(External, -1920, 100));

        Assert.Equal(new RectInt32(-1620, 300, 200, 50), result.Shown);
    }

    [Fact]
    public void Identical_monitors_are_told_apart()
    {
        var profile = Placed(new(2620, 982, 200, 50),
            new[] { Mon(External, 0, 0, primary: true), Mon(Second, 1920, 0) }, DockEdge.Bottom);

        // The two swap places.
        var result = Resolve(profile, Mon(Second, 0, 0, primary: true), Mon(External, 1920, 0));

        Assert.Equal(new RectInt32(700, 982, 200, 50), result.Shown);
    }

    // ---- The monitor changes size or scale ----------------------------------

    [Fact]
    public void A_smaller_resolution_keeps_the_relative_spot_and_the_edge()
    {
        // Dead centre along the bottom: (1920 - 200) / 2.
        var profile = Placed(new(860, 982, 200, 50), new[] { Mon(External, 0, 0, primary: true) }, DockEdge.Bottom);

        var result = Resolve(profile, Mon(External, 0, 0, 1600, 900, primary: true));

        Assert.Equal(new RectInt32(700, 802, 200, 50), result.Shown);
    }

    [Fact]
    public void A_dock_in_a_corner_stays_in_that_corner_at_another_resolution()
    {
        var profile = Placed(new(1720, 982, 200, 50), new[] { Mon(External, 0, 0, primary: true) });

        var result = Resolve(profile, Mon(External, 0, 0, 2560, 1440, primary: true));

        Assert.Equal(new RectInt32(2360, 1342, 200, 50), result.Shown);
    }

    [Fact]
    public void A_scaling_change_resizes_the_dock_for_the_new_scale()
    {
        var profile = Placed(new(1720, 400, 200, 50), new[] { Mon(External, 0, 0, primary: true) }, DockEdge.Right);

        var result = Resolve(profile, Mon(External, 0, 0, scale: 1.25, primary: true));

        Assert.Equal(250, result.Shown.Width);
        Assert.Equal(63, result.Shown.Height); // 62.5, rounded up so content is never clipped
        Assert.Equal(1920 - 250, result.Shown.X);
    }

    [Fact]
    public void A_taskbar_that_grows_pushes_a_bottom_dock_up()
    {
        var before = Mon(External, 0, 0, primary: true);
        var profile = Placed(new(860, 982, 200, 50), new[] { before }, DockEdge.Bottom);

        var result = Resolve(profile, before with { WorkArea = new(0, 0, 1920, 980) });

        Assert.Equal(930, result.Shown.Y);
        Assert.Equal(860, result.Shown.X);
    }

    [Fact]
    public void Changing_back_restores_the_exact_position()
    {
        var original = Mon(External, 0, 0, primary: true);
        var profile = Placed(new(333, 217, 200, 50), new[] { original });

        Resolve(profile, Mon(External, 0, 0, 1366, 768, 1.5, primary: true));

        Assert.Equal(new RectInt32(333, 217, 200, 50), Resolve(profile, original).Shown);
    }

    [Fact]
    public void Adding_items_grows_the_dock_without_moving_its_corner()
    {
        var monitor = Mon(External, 0, 0, primary: true);
        var profile = Placed(new(300, 982, 200, 50), new[] { monitor }, DockEdge.Bottom);

        var wider = DockPlacement.Resolve(profile, new[] { monitor }, 260, H)!;

        Assert.Equal(300, wider.Shown.X);
    }

    // ---- The monitor goes away and comes back -------------------------------

    [Fact]
    public void A_missing_monitor_falls_back_to_the_same_edge_of_the_primary_and_saves_nothing()
    {
        var both = new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0, 2560, 1440) };
        var profile = Placed(new(1920 + 2360, 700, 200, 50), both, DockEdge.Right);
        var home = Resolve(profile, both);
        string saved = Snapshot(profile);

        var away = Resolve(profile, both[0]);

        Assert.True(away.IsFallback);
        Assert.Equal(1720, away.Shown.X);
        Assert.InRange(away.Shown.Y, 0, 982);
        Assert.False(DockPlacement.TryAdoptMonitor(profile, away));
        Assert.Equal(saved, Snapshot(profile));

        var back = Resolve(profile, both);
        Assert.Equal(home.Shown, back.Shown);
        Assert.False(back.IsFallback);
    }

    [Fact]
    public void Fallback_goes_to_the_primary_even_if_another_monitor_now_has_those_coordinates()
    {
        var profile = Placed(new(2100, 300, 200, 50),
            new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) });

        var result = Resolve(profile, Mon(Second, 1920, 0), Mon(Laptop, 0, 0, primary: true));

        Assert.True(result.IsFallback);
        Assert.Equal(new RectInt32(180, 300, 200, 50), result.Shown);
    }

    [Fact]
    public void Moving_the_dock_while_its_monitor_is_missing_makes_the_new_spot_its_home()
    {
        var laptop = Mon(Laptop, 0, 0, primary: true);
        var both = new[] { laptop, Mon(External, 1920, 0) };
        var profile = Placed(new(2100, 300, 200, 50), both);

        DockPlacement.Capture(profile, new(40, 60, 200, 50), new[] { laptop });

        Assert.Equal(new RectInt32(40, 60, 200, 50), Resolve(profile, both).Shown);
    }

    // ---- Mirrored monitors --------------------------------------------------

    private static MonitorInfo Mirrored() =>
        Mon(Laptop, 0, 0, primary: true) with { DevicePaths = new[] { Laptop, External } };

    [Fact]
    public void A_dock_placed_on_one_monitor_is_found_when_it_is_mirrored()
    {
        var profile = Placed(new(2100, 300, 200, 50),
            new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) });

        var result = Resolve(profile, Mon(Second, -1080, 0), Mirrored());

        Assert.False(result.IsFallback);
        Assert.Equal(new RectInt32(180, 300, 200, 50), result.Shown);
    }

    [Fact]
    public void A_dock_placed_while_mirrored_survives_losing_either_monitor()
    {
        var profile = Placed(new(300, 200, 200, 50), new[] { Mirrored() });

        Assert.False(Resolve(profile, Mon(External, 0, 0, primary: true)).IsFallback);
        Assert.False(Resolve(profile, Mon(Laptop, 0, 0, primary: true)).IsFallback);
    }

    // ---- Configs without a monitor ------------------------------------------

    [Fact]
    public void An_older_config_stays_exactly_where_it_was_and_then_follows_its_monitor()
    {
        var profile = JsonSerializer.Deserialize<DockProfile>(
            """{ "Snapped": false, "FreeX": 2100, "FreeY": 300 }""")!;
        var laptop = Mon(Laptop, 0, 0, primary: true);
        var first = Resolve(profile, laptop, Mon(External, 1920, 0));
        Assert.Equal(new RectInt32(2100, 300, 200, 50), first.Shown);

        Assert.True(DockPlacement.TryAdoptMonitor(profile, first));
        Assert.False(DockPlacement.TryAdoptMonitor(profile, first)); // once is enough

        Assert.Equal((2100, 300), (profile.FreeX, profile.FreeY));
        Assert.Equal(new RectInt32(-1740, 300, 200, 50),
            Resolve(profile, laptop, Mon(External, -1920, 0)).Shown);
    }

    [Fact]
    public void An_older_config_whose_monitor_is_missing_is_shown_but_not_adopted()
    {
        var profile = new DockProfile { FreeX = 2100, FreeY = 300 };

        var result = Resolve(profile, Mon(Laptop, 0, 0, primary: true));

        Assert.True(result.IsFallback);
        Assert.Equal(new RectInt32(1720, 300, 200, 50), result.Shown);
        Assert.False(DockPlacement.TryAdoptMonitor(profile, result));
        Assert.Null(profile.Monitor);
        Assert.Equal(2100, profile.FreeX);
    }

    [Fact]
    public void Without_device_paths_from_Windows_coordinates_decide()
    {
        var laptop = Mon(Laptop, 0, 0, primary: true);
        var external = Mon(External, 1920, 0);
        var profile = Placed(new(2100, 300, 200, 50), new[] { laptop, external });
        var none = Array.Empty<string>();

        var result = Resolve(profile, laptop with { DevicePaths = none }, external with { DevicePaths = none });

        Assert.False(result.IsFallback);
        Assert.Equal(new RectInt32(2100, 300, 200, 50), result.Shown);
    }

    [Fact]
    public void A_dock_whose_monitor_is_the_one_Windows_would_not_name_is_not_moved_away()
    {
        var laptop = Mon(Laptop, 0, 0, primary: true);
        var external = Mon(External, 1920, 0);
        var profile = Placed(new(2100, 300, 200, 50), new[] { laptop, external });

        var result = Resolve(profile, laptop, external with { DevicePaths = Array.Empty<string>() });

        Assert.False(result.IsFallback);
        Assert.Equal(new RectInt32(2100, 300, 200, 50), result.Shown);
    }

    [Fact]
    public void A_never_placed_dock_learns_its_monitor_and_stays_unplaced()
    {
        var profile = new DockProfile();
        var monitors = new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) };
        var first = DockPlacement.Resolve(profile, monitors, W, H, new PointInt32(2500, 500))!;

        Assert.True(DockPlacement.TryAdoptMonitor(profile, first));
        Assert.False(DockPlacement.TryAdoptMonitor(profile, first));

        Assert.Null(profile.FreeX);
        Assert.Null(profile.FreeY);
        Assert.Equal(new[] { External }, profile.Monitor!.DevicePaths);
        // Wherever its window has ended up, it goes back to that monitor.
        var later = DockPlacement.Resolve(profile, monitors, W, H, new PointInt32(500, 500))!;
        Assert.Equal(1920, later.Monitor.Bounds.X);
    }

    [Fact]
    public void A_dock_placed_while_Windows_gave_no_paths_gains_them_and_keeps_its_geometry()
    {
        var laptop = Mon(Laptop, 0, 0, primary: true);
        var external = Mon(External, 1920, 0);
        var none = Array.Empty<string>();
        var profile = Placed(new(2100, 300, 200, 50),
            new[] { laptop with { DevicePaths = none }, external with { DevicePaths = none } });
        double relativeX = profile.Monitor!.RelativeX;

        Assert.True(DockPlacement.TryAdoptMonitor(profile, Resolve(profile, laptop, external)));

        Assert.Equal(new[] { External }, profile.Monitor.DevicePaths);
        Assert.Equal(relativeX, profile.Monitor.RelativeX);
        Assert.Equal(1920, profile.Monitor.WorkX);
        Assert.Equal((2100, 300), (profile.FreeX, profile.FreeY));
    }

    [Fact]
    public void A_never_placed_dock_is_bottom_centre_of_the_primary()
    {
        var result = Resolve(new DockProfile(), Mon(External, -1920, 0), Mon(Laptop, 0, 0, primary: true));

        Assert.Equal(new RectInt32(860, 974, 200, 50), result.Shown);
        Assert.False(result.IsFallback);
    }

    [Fact]
    public void A_never_placed_dock_stays_on_the_monitor_its_window_is_on()
    {
        var monitors = new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) };

        var result = DockPlacement.Resolve(
            new DockProfile(), monitors, W, H, new PointInt32(2500, 500))!;

        Assert.Equal(1920, result.Monitor.Bounds.X);
    }

    [Fact]
    public void The_monitor_is_kept_in_the_file_and_absent_from_it_when_unknown()
    {
        var path = Path.Combine(Path.GetTempPath(), $"anchor-placement-{Guid.NewGuid():N}.json");
        try
        {
            var config = new DockConfig();
            config.Docks.Add(new DockProfile { FreeX = 1, FreeY = 2 });
            Assert.True(DockStore.ExportTo(config, path));
            Assert.DoesNotContain("Monitor", File.ReadAllText(path));

            var monitors = new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) };
            config.Docks[0] = Placed(new(2100, 300, 200, 50), monitors);
            Assert.True(DockStore.ExportTo(config, path));

            var loaded = DockStore.ImportFrom(path)!.Docks[0];
            Assert.Equal(Snapshot(config.Docks[0]), Snapshot(loaded));
            Assert.Equal(new[] { External }, loaded.Monitor!.DevicePaths);
        }
        finally
        {
            File.Delete(path);
        }
    }

    [Fact]
    public void A_hand_edited_monitor_with_nothing_in_it_does_not_throw()
    {
        var profile = JsonSerializer.Deserialize<DockProfile>(
            """{ "FreeX": 100, "FreeY": 100, "Monitor": { "DevicePaths": null, "RelativeX": 9 } }""")!;

        var result = Resolve(profile, Mon(Laptop, 0, 0, primary: true));

        Assert.InRange(result.Shown.X, 0, 1720);
    }

    // ---- Picking a monitor, resetting, odd sizes -----------------------------

    [Fact]
    public void Picking_a_monitor_puts_the_dock_there_and_the_picker_agrees()
    {
        var monitors = new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) };
        var profile = Placed(new(100, 100, 200, 50), monitors);

        DockPlacement.PlaceOnMonitor(profile, monitors[1]);

        Assert.Equal(1, DockPlacement.IndexOfMonitor(profile, monitors));
        Assert.Equal(1920, Resolve(profile, monitors).Monitor.Bounds.X);
        // The picker follows the monitor, not the old coordinates.
        Assert.Equal(0, DockPlacement.IndexOfMonitor(
            profile, new[] { Mon(External, 0, 0), Mon(Laptop, 1920, 0, primary: true) }));
    }

    [Fact]
    public void Clearing_forgets_the_monitor_too()
    {
        var profile = Placed(new(100, 100, 200, 50), new[] { Mon(External, 0, 0) });

        DockPlacement.Clear(profile);

        Assert.Null(profile.FreeX);
        Assert.Null(profile.FreeY);
        Assert.Null(profile.Monitor);
    }

    [Fact]
    public void A_dock_belongs_to_the_monitor_showing_most_of_it()
    {
        var monitors = new[] { Mon(Laptop, 0, 0, primary: true), Mon(External, 1920, 0) };

        Assert.Equal(new[] { External }, Placed(new(1880, 300, 200, 50), monitors).Monitor!.DevicePaths);
        Assert.Equal(new[] { Laptop }, Placed(new(1760, 300, 200, 50), monitors).Monitor!.DevicePaths);
    }

    [Fact]
    public void A_dock_wider_than_its_monitor_starts_at_the_near_side()
    {
        var monitor = Mon(External, 100, 0, 1080, 1920, primary: true);
        var profile = Placed(new(300, 200, 200, 50), new[] { monitor });

        var result = DockPlacement.Resolve(profile, new[] { monitor }, 1500, H)!;

        Assert.Equal(100, result.Shown.X);
    }

    [Fact]
    public void No_monitors_means_no_placement()
    {
        var none = Array.Empty<MonitorInfo>();

        Assert.Null(DockPlacement.Resolve(new DockProfile { FreeX = 1, FreeY = 1 }, none, W, H));
        Assert.Equal(-1, DockPlacement.IndexOfMonitor(new DockProfile(), none));
    }

    // ---- Auto-hide ----------------------------------------------------------

    [Fact]
    public void An_edge_gains_a_neighbour_when_a_monitor_is_added_beyond_it()
    {
        var external = Mon(External, 0, 0, primary: true);
        var profile = Placed(new(1720, 400, 200, 50), new[] { external }, DockEdge.Right);

        Assert.False(Resolve(profile, external).EdgeHasNeighbor);
        Assert.True(Resolve(profile, external, Mon(Laptop, 1920, 0)).EdgeHasNeighbor);
        Assert.False(Resolve(profile, external, Mon(Laptop, -1920, 0)).EdgeHasNeighbor);
        // Beside the edge, but not where the dock is.
        Assert.False(Resolve(profile, external, Mon(Laptop, 1920, 800)).EdgeHasNeighbor);
    }

    [Fact]
    public void A_monitor_sharing_only_part_of_the_docks_span_is_still_a_neighbour()
    {
        var external = Mon(External, 0, 0, primary: true);
        var profile = Placed(new(1720, 400, 200, 50), new[] { external }, DockEdge.Right);

        // Starts below the dock's middle, so only its bottom 10px are beside the other monitor.
        Assert.True(Resolve(profile, external, Mon(Laptop, 1920, 440)).EdgeHasNeighbor);
        Assert.False(Resolve(profile, external, Mon(Laptop, 1920, 450)).EdgeHasNeighbor);
    }

    [Theory]
    [InlineData(-175, 400, 175, 0, 25, 50)]  // left, mid-slide
    [InlineData(-194, 400, 194, 0, 6, 50)]   // left, hidden
    [InlineData(1914, 400, 0, 0, 6, 50)]     // right, hidden
    [InlineData(700, -44, 0, 44, 200, 6)]    // top, hidden
    [InlineData(700, 1074, 0, 0, 200, 6)]    // bottom, hidden
    public void A_dock_past_an_edge_keeps_only_the_part_on_its_monitor(
        int x, int y, int partX, int partY, int partW, int partH)
    {
        var part = DockPlacement.PartOnMonitor(
            new RectInt32(x, y, 200, 50), new RectInt32(0, 0, 1920, 1080));

        Assert.Equal(new RectInt32(partX, partY, partW, partH), part);
    }

    [Fact]
    public void A_dock_wholly_on_its_monitor_is_not_clipped()
    {
        var bounds = new RectInt32(-1080, 5, 1080, 1920);

        Assert.Null(DockPlacement.PartOnMonitor(new RectInt32(-1080, 400, 200, 50), bounds));
        Assert.Null(DockPlacement.PartOnMonitor(new RectInt32(-200, 1875, 200, 50), bounds));
    }

    [Fact]
    public void A_shared_edge_waits_for_the_cursor_to_rest_and_an_outer_one_does_not()
    {
        Assert.True(DockPlacement.ShouldReveal(sharedEdge: false, TimeSpan.Zero));
        Assert.False(DockPlacement.ShouldReveal(sharedEdge: true, TimeSpan.FromMilliseconds(100)));
        Assert.True(DockPlacement.ShouldReveal(sharedEdge: true, DockPlacement.SharedEdgeDwell));
        Assert.True(DockPlacement.RevealDepth(true) > DockPlacement.RevealDepth(false));
    }

    [Theory]
    [InlineData(DockEdge.Right, 1919, 425, 2077, 425)]
    [InlineData(DockEdge.Left, 0, 425, -100, 425)]
    [InlineData(DockEdge.Top, 1800, 0, 1800, -100)]
    [InlineData(DockEdge.Bottom, 1800, 1079, 1800, 1200)]
    public void The_reveal_edge_ends_where_the_monitor_does(
        DockEdge edge, int atX, int atY, int beyondX, int beyondY)
    {
        var bounds = new RectInt32(0, 0, 1920, 1080);
        var shown = new RectInt32(1720, 400, 200, 50);
        bool At(int x, int y) =>
            DockPlacement.IsAtRevealEdge(edge, new PointInt32(x, y), shown, bounds, depth: 6, pad: 24);

        Assert.True(At(atX, atY));
        Assert.False(At(beyondX, beyondY)); // a cursor on the next monitor must not move the dock
        Assert.False(At(960, 540));
    }

    // ---- Noticing a change ---------------------------------------------------

    [Theory]
    [InlineData(0x007E, 32, true)]    // WM_DISPLAYCHANGE
    [InlineData(0x001A, 0x2F, true)]  // WM_SETTINGCHANGE, work area
    [InlineData(0x02E0, 0, true)]     // WM_DPICHANGED
    [InlineData(0x0218, 0x12, true)]  // WM_POWERBROADCAST, resumed
    [InlineData(0x0218, 0x07, true)]  // ... resumed with the user present
    [InlineData(0x0218, 0x04, false)] // ... about to sleep
    [InlineData(0x0218, 0x0A, false)] // ... battery level changed
    [InlineData(0x0312, 0x4143, false)] // WM_HOTKEY
    public void Only_messages_that_can_move_a_dock_trigger_recovery(int message, int wParam, bool expected)
    {
        Assert.Equal(expected, Anchor.DockManager.MayMoveDocks((uint)message, wParam));
    }

    // ---- Reading the real monitors ------------------------------------------

    [Fact]
    public void The_current_monitors_can_be_read()
    {
        // Zero is legitimate where there is no display (a CI agent), so this checks shape, not count.
        var monitors = DisplayMonitors.Query();

        Assert.True(monitors.Count(m => m.IsPrimary) <= 1);
        Assert.All(monitors, m =>
        {
            Assert.True(m.Bounds.Width > 0 && m.Bounds.Height > 0 && m.Scale > 0);
            Assert.All(m.DevicePaths, p => Assert.StartsWith(@"\\?\", p));
        });
    }
}
