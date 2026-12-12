using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Text;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("Fenix V3 to FSiPanel")]
[assembly: System.Reflection.AssemblyProduct("Fenix V3 to FSiPanel")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]

 // Keep standard button activation, focus navigation and accessibility for the file picker.
internal sealed class FileTile : Button
{
    public string SelectedPath = "";
    public bool Dragging;
    private bool hover;
    private readonly Font title = new Font("Microsoft YaHei UI", 11, FontStyle.Bold);
    private readonly Font detail = new Font("Microsoft YaHei UI", 9);
    public FileTile()
    {
        SetStyle(ControlStyles.UserPaint | ControlStyles.OptimizedDoubleBuffer, true);
        Cursor = Cursors.Hand;
        AccessibleName = "选择 Fenix V3 数据库";
        AllowDrop = true;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) { title.Dispose(); detail.Dispose(); }
        base.Dispose(disposing);
    }

    protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
    protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }
    protected override void OnPaint(PaintEventArgs e)
    {
        var g = e.Graphics;
        g.Clear(Parent.BackColor);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        bool selected = SelectedPath.Length > 0;
        bool active = Enabled && (Dragging || hover || (Focused && ShowFocusCues));
        float scale = Width / 516f;
        var blue = Color.FromArgb(27, 90, 199);
        var border = active ? blue : Color.FromArgb(166, 191, 224);
        var area = new RectangleF(2, 2, Width - 4, Height - 4);
        float d = 24 * scale;
        using (var frame = new GraphicsPath())
        using (var fill = new SolidBrush(active ? Color.FromArgb(235,243,255) : Color.FromArgb(247,250,255)))
        using (var edge = new Pen(border, 1.4f * scale)) {
            frame.AddArc(area.Left, area.Top, d, d, 180, 90);
            frame.AddArc(area.Right-d, area.Top, d, d, 270, 90);
            frame.AddArc(area.Right-d, area.Bottom-d, d, d, 0, 90);
            frame.AddArc(area.Left, area.Bottom-d, d, d, 90, 90);
            frame.CloseFigure();
            if (!selected && !active) edge.DashPattern = new float[] { 5, 4 };
            g.FillPath(fill, frame);
            g.DrawPath(edge, frame);
        }
        var state = g.Save();
        g.TranslateTransform(Width/2f, Height*.29f);
        g.ScaleTransform(scale,scale);
        using (var pen = new Pen(blue, 2.1f))
        using (var bg = new SolidBrush(Color.FromArgb(225,237,255))) {
            pen.LineJoin = LineJoin.Round;
            pen.StartCap = pen.EndCap = LineCap.Round;
            g.FillEllipse(bg,-24,-24,48,48);
            if (selected && !Dragging) {
                g.DrawEllipse(pen,-11,-13,22,8);
                g.DrawLine(pen,-11,-9,-11,9);
                g.DrawLine(pen,11,-9,11,9);
                g.DrawArc(pen,-11,-4,22,8,0,180);
                g.DrawArc(pen,-11,5,22,8,0,180);
            } else {
                g.DrawLine(pen,0,4,0,-11);
                g.DrawLines(pen,new Point[] {new Point(-6,-5),new Point(0,-11),new Point(6,-5)});
                g.DrawLines(pen,new Point[] {new Point(-11,3),new Point(-11,10),new Point(11,10),new Point(11,3)});
            }
        }
        g.Restore(state);
        string name = Dragging ? "松开以选择文件" : selected ? Path.GetFileName(SelectedPath) : "选择 Fenix V3 数据库";
        string hint = selected ? (Enabled ? "点击更换文件" : "正在处理所选文件") : "点击选择，或将 .s3db 文件拖到这里";
        var flags = TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter |
            TextFormatFlags.SingleLine | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPrefix;
        TextRenderer.DrawText(g, name, title, new Rectangle(16,Height*49/100,Width-32,Height/5),
            selected ? Color.FromArgb(25,44,74) : blue, flags);
        TextRenderer.DrawText(g, hint, detail, new Rectangle(12,Height*68/100,Width-24,Height/5),
            Color.FromArgb(82,100,128), flags);
    }
}

internal sealed class NavDataWindow : Form
{
    private readonly string home = Path.GetDirectoryName(typeof(NavDataWindow).Assembly.Location);
    private readonly FileTile picker = new FileTile();
    private readonly TextBox output = new TextBox();
    private readonly TextBox node = new TextBox();
    private readonly TextBox log = new TextBox();
    private readonly Button convert = new Button();
    private readonly LinkLabel settings = new LinkLabel();
    private readonly LinkLabel details = new LinkLabel();
    private readonly LinkLabel retry = new LinkLabel();
    private readonly Label status = new Label();
    private readonly Label destination = new Label();
    private readonly ProgressBar progress = new ProgressBar();
    private readonly ToolTip tip = new ToolTip();
    private readonly Form options = new Form();
    private readonly Color blue = Color.FromArgb(27,90,199);
    private readonly Color ink = Color.FromArgb(24,42,71);
    private readonly Color muted = Color.FromArgb(85,100,124);
    private string resultFolder, packageFolder;
    private bool running, ready;

    [STAThread]
    private static void Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        using (var window = new NavDataWindow()) {
            if (args.Length == 1 && File.Exists(args[0])) window.SelectInput(Path.GetFullPath(args[0]));
            Application.Run(window);
        }
    }

    private NavDataWindow()
    {
        SuspendLayout();
        Text = "Fenix V3 to FSiPanel";
        Font = new Font("Microsoft YaHei UI", 9.5F);
        ForeColor = ink;
        BackColor = Color.White;
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedSingle;
        MaximizeBox = false;
        AutoScaleDimensions = new SizeF(96,96);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(580,412);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        var title = new Label { Text = "Fenix V3 to FSiPanel", Font = new Font(Font.FontFamily,16,FontStyle.Bold),
            AutoSize = true, Location = new Point(28,21) };
        var subtitle = new Label { Text = "Fenix V3   →   Navdata  +  EXE 安装包", AutoSize = true,
            Location = new Point(31,58), ForeColor = muted };
        Controls.AddRange(new Control[]{ title,subtitle });
        AddLink(settings,"高级设置",450,31,98,delegate { ShowSettings(); });
        picker.SetBounds(32,96,516,156);
        picker.TabIndex = 0;
        picker.Click += delegate {
            using (var dlg = new OpenFileDialog { Title = "选择 Fenix V3 数据库",
                Filter = "Fenix V3 数据库|*.s3db;*.sqlite;*.db|所有文件|*.*", CheckFileExists = true }) {
                if (dlg.ShowDialog(this) == DialogResult.OK) SelectInput(dlg.FileName);
            }
        };
        picker.DragEnter += delegate(object sender, DragEventArgs e) {
            var files = e.Data.GetData(DataFormats.FileDrop) as string[];
            picker.Dragging = !running && files != null && files.Length == 1 && File.Exists(files[0]);
            e.Effect = picker.Dragging ? DragDropEffects.Copy : DragDropEffects.None;
            picker.Invalidate();
        };
        picker.DragLeave += delegate { picker.Dragging = false; picker.Invalidate(); };
        picker.DragDrop += delegate(object sender, DragEventArgs e) {
            picker.Dragging = false;
            var files = e.Data.GetData(DataFormats.FileDrop) as string[];
            if (!running && files != null && files.Length == 1 && File.Exists(files[0])) SelectInput(files[0]);
            picker.Invalidate();
        };
        destination.SetBounds(33,259,514,27);
        destination.ForeColor = muted;
        destination.UseMnemonic = false;
        destination.AutoEllipsis = true;
        destination.TextAlign = ContentAlignment.MiddleLeft;
        progress.SetBounds(33,288,514,5);
        progress.Style = ProgressBarStyle.Marquee;
        progress.MarqueeAnimationSpeed = 25;
        progress.Visible = false;
        convert.SetBounds(33,302,514,48);
        convert.Font = new Font(Font.FontFamily,11,FontStyle.Bold);
        convert.FlatStyle = FlatStyle.Flat;
        convert.FlatAppearance.BorderSize = 0;
        convert.ForeColor = Color.White;
        convert.Cursor = Cursors.Hand;
        convert.TabIndex = 1;
        convert.Click += delegate {
            if (running) return;
            if (ready) OpenResult(); else StartConversion();
        };
        status.SetBounds(32,359,394,32);
        status.TextAlign = ContentAlignment.MiddleLeft;
        status.ForeColor = muted;
        status.AutoEllipsis = true;
        status.UseMnemonic = false;
        Controls.AddRange(new Control[]{picker,destination,progress,convert,status});
        AddLink(details,"查看日志",462,360,86,delegate { ShowLog(); });
        AddLink(retry,"再次转换",355,360,100,delegate { StartConversion(); });
        log.Multiline = true;
        log.ReadOnly = true;
        log.WordWrap = false;
        log.ScrollBars = ScrollBars.Both;
        log.Font = new Font("Consolas",9F);
        log.Dock = DockStyle.Fill;
        log.MaxLength = 0;
        ConfigureOptions();
        ResetState();
        FormClosing += delegate(object sender, FormClosingEventArgs e) {
            if (!running) return;
            e.Cancel = true;
            SetStatus("转换仍在进行，请等待完成。", muted);
        };
        FormClosed += delegate { options.Dispose(); log.Dispose(); tip.Dispose(); };
        ResumeLayout(false);
        PerformLayout();
    }
    private void AddLink(LinkLabel link, string caption, int x, int y, int width, EventHandler handler)
    {
        link.Text = caption;
        link.SetBounds(x,y,width,30);
        link.TabIndex = Controls.Count + 2;
        link.TextAlign = ContentAlignment.MiddleRight;
        link.LinkColor = blue;
        link.LinkBehavior = LinkBehavior.HoverUnderline;
        link.Click += handler;
        Controls.Add(link);
    }

    private void ConfigureOptions()
    {
        options.SuspendLayout();
        options.Text = "高级设置";
        options.ShowInTaskbar = false;
        options.StartPosition = FormStartPosition.CenterParent;
        options.Font = Font;
        options.AutoScaleDimensions = new SizeF(96,96);
        options.AutoScaleMode = AutoScaleMode.Dpi;
        options.ClientSize = new Size(614,191);
        options.FormBorderStyle = FormBorderStyle.FixedDialog;
        options.MaximizeBox = options.MinimizeBox = false;
        options.BackColor = Color.White;
        var fields = new TableLayoutPanel { Dock=DockStyle.Top,Height=94,Padding=new Padding(16,14,16,0),
            ColumnCount=3,RowCount=2 };
        fields.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,125));
        fields.ColumnStyles.Add(new ColumnStyle(SizeType.Percent,100));
        fields.ColumnStyles.Add(new ColumnStyle(SizeType.Absolute,82));
        for(int i=0;i<2;i++) fields.RowStyles.Add(new RowStyle(SizeType.Absolute,38));
        options.Controls.Add(fields);
        AddField(fields,0,"输出目录",output,delegate { ChooseFolder(output); });
        AddField(fields,1,"Node.js",node,delegate { ChooseFile(node,"Node.js|node.exe"); });
        options.Controls.Add(new Label { AutoSize = true, ForeColor = muted, Location = new Point(18,96),
            Text = "留空时使用默认输出目录和内置 Node.js。" });
        var cancel = new Button { Text="取消",DialogResult=DialogResult.Cancel };
        var save = new Button { Text="确定",DialogResult=DialogResult.OK };
        cancel.SetBounds(385,138,100,35);
        save.SetBounds(495,138,100,35);
        options.Controls.AddRange(new Control[]{ cancel,save });
        options.AcceptButton = save;
        options.CancelButton = cancel;
        options.ResumeLayout(true);
    }

    private void ShowSettings()
    {
        if (running) return;
        var boxes = new[] { output,node };
        string[] old = Array.ConvertAll(boxes,b=>b.Text);
        var decision = options.ShowDialog(this);
        if (decision != DialogResult.OK) {
            for(int i=0;i<boxes.Length;i++) boxes[i].Text=old[i];
            return;
        }
        bool changed = false;
        for(int i=0;i<boxes.Length;i++) changed |= boxes[i].Text!=old[i];
        if (changed) ResetState();
    }

    private void ShowLog()
    {
        using (var viewer = new Form { Text="转换日志",StartPosition=FormStartPosition.CenterParent,
            ClientSize=new Size(720,430),ShowInTaskbar=false }) {
            viewer.Controls.Add(log);
            try { viewer.ShowDialog(this); }
            finally { viewer.Controls.Remove(log); }
        }
    }

    private void SetStatus(string message, Color color)
    {
        status.Text = message;
        status.ForeColor = color;
        tip.SetToolTip(status,message);
    }

    private string OutputRoot()
    {
        return String.IsNullOrWhiteSpace(output.Text) ? Path.Combine(home,"output") : output.Text.Trim();
    }

    private void ShowDestination()
    {
        string path = ready ? resultFolder : OutputRoot();
        destination.Text = ready ? "已保存至  " + path :
            String.IsNullOrWhiteSpace(output.Text) ? "自动保存到程序目录下的 output 文件夹" : "保存至  " + path;
        tip.SetToolTip(destination,path);
    }

    private void RefreshButtons()
    {
        bool selected = picker.SelectedPath.Length != 0;
        picker.Enabled = settings.Enabled = !running;
        progress.Visible = running;
        retry.Visible = ready && selected && !running;
        status.Width = (retry.Visible ? retry.Left : details.Left) - status.Left - 4;
        details.Visible = running || log.TextLength > 0;
        convert.Text = running ? "正在转换…" :
            ready ? "打开结果目录" : "开始转换";
        convert.Enabled = !running && (ready || selected);
        convert.BackColor = convert.Enabled ? blue : Color.FromArgb(228,235,246);
        AcceptButton = convert.Enabled ? (IButtonControl)convert : picker;
    }

    private void ResetState()
    {
        ready = false;
        resultFolder = packageFolder = null;
        log.Clear();
        RefreshButtons();
        ShowDestination();
        string mode = "导出 FSiPanel 导航数据";
        SetStatus(mode,muted);
    }

    private void SelectInput(string path)
    {
        if (running) return;
        picker.SelectedPath = path;
        picker.AccessibleName = "更换数据库，当前文件 " + Path.GetFileName(path);
        tip.SetToolTip(picker,path);
        picker.Invalidate();
        ResetState();
        convert.Focus();
    }

    private void OpenResult()
    {
        try {
            if (!Directory.Exists(resultFolder)) throw new DirectoryNotFoundException("结果目录已移动或删除。");
            Process.Start(new ProcessStartInfo(resultFolder) { UseShellExecute = true });
        } catch (Exception ex) { SetStatus(ex.Message, Color.Firebrick); }
    }

    private static void AddField(TableLayoutPanel fields, int row, string label, TextBox box, EventHandler browse)
    {
        fields.Controls.Add(new Label {
            Text = label, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleLeft
        }, 0, row);
        box.Dock = DockStyle.Fill;
        fields.Controls.Add(box, 1, row);
        if (browse == null) {
            fields.SetColumnSpan(box, 2);
            return;
        }
        var button = new Button { Text = "浏览…", Dock = DockStyle.Fill };
        button.Click += browse;
        fields.Controls.Add(button, 2, row);
    }

    private static void ChooseFile(TextBox destination, string filter)
    {
        using (var dialog = new OpenFileDialog { Filter = filter, CheckFileExists = true }) {
            if (dialog.ShowDialog() == DialogResult.OK) destination.Text = dialog.FileName;
        }
    }

    private static void ChooseFolder(TextBox destination)
    {
        using (var dialog = new FolderBrowserDialog()) {
            if (Directory.Exists(destination.Text)) dialog.SelectedPath = destination.Text;
            if (dialog.ShowDialog() == DialogResult.OK) destination.Text = dialog.SelectedPath;
        }
    }

    private void StartConversion()
    {
        if (running) return;
        if (!File.Exists(picker.SelectedPath)) {
            SetStatus("找不到数据库，请重新选择文件。",Color.Firebrick);
            return;
        }
        var args = new List<string> { "convert", "--db", picker.SelectedPath, "--out", OutputRoot() };
        StartTask(args);
    }

    private string NodeExecutable()
    {
        if (!String.IsNullOrWhiteSpace(node.Text)) {
            if (File.Exists(node.Text.Trim())) return node.Text.Trim();
            throw new FileNotFoundException("指定的 node.exe 不存在。");
        }
        string local = Path.Combine(home, "runtime", "node.exe");
        if (File.Exists(local)) return local;
        string system = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "nodejs", "node.exe");
        if (File.Exists(system)) return system;
        foreach (var folder in (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)) {
            if (String.IsNullOrWhiteSpace(folder)) continue;
            string candidate = Path.Combine(folder.Trim().Trim('"'), "node.exe");
            if (File.Exists(candidate)) return candidate;
        }
        throw new FileNotFoundException("找不到 Node.js。请安装 Node.js 22.13 或更新版本，或选择 node.exe。");
    }

    private static string Quote(string value)
    {
        var quoted = new StringBuilder("\"");
        int slashes = 0;
        foreach (char character in value) {
            if (character == '\\') {
                slashes++;
                continue;
            }
            quoted.Append('\\', character == '"' ? 2 * slashes + 1 : slashes);
            quoted.Append(character);
            slashes = 0;
        }
        quoted.Append('\\', 2 * slashes);
        return quoted.Append('"').ToString();
    }

    private void StartTask(List<string> args)
    {
        if (running) return;
        ready = false;
        args.Insert(0, Path.Combine(home, "Convert.cjs"));
        log.Clear();
        resultFolder = null;
        packageFolder = null;
        Process process = null;
        try {
            process = new Process { StartInfo = new ProcessStartInfo {
                FileName = NodeExecutable(),
                Arguments = String.Join(" ", args.ConvertAll(Quote).ToArray()),
                WorkingDirectory = home,
                WindowStyle = ProcessWindowStyle.Hidden,
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8,
                StandardErrorEncoding = Encoding.UTF8
            } };
            var runner = process;
            runner.OutputDataReceived += RecordLine;
            runner.ErrorDataReceived += RecordLine;
            runner.Start();
            runner.BeginOutputReadLine();
            runner.BeginErrorReadLine();
            running = true;
            RefreshButtons();
            ShowDestination();
            SetStatus("正在读取数据库并转换机场程序…",blue);
            System.Threading.ThreadPool.QueueUserWorkItem(delegate {
                runner.WaitForExit();
                int exitCode = runner.ExitCode;
                runner.Dispose();
                BeginInvoke((MethodInvoker)delegate { Finish(exitCode); });
            });
        } catch (Exception exception) {
            if (process != null) process.Dispose();
            running = false;
            log.AppendText(exception.Message + Environment.NewLine);
            SetStatus(exception.Message,Color.Firebrick);
            RefreshButtons();
        }
    }

    private void RecordLine(object sender, DataReceivedEventArgs e)
    {
        if (e.Data == null || IsDisposed) return;
        BeginInvoke((MethodInvoker)delegate {
            string line = e.Data;
            log.AppendText(line + Environment.NewLine);
            if (line.StartsWith("WORK_FOLDER=")) resultFolder = line.Substring("WORK_FOLDER=".Length);
            else if (line.StartsWith("PACK_FAILED=")) resultFolder = Path.GetDirectoryName(line.Substring("PACK_FAILED=".Length));
            else if (line.StartsWith("PACKAGE_READY=")) packageFolder = line.Substring("PACKAGE_READY=".Length);
            else if (line.StartsWith("STATUS=")) SetStatus(line.Substring(7),blue);
        });
    }

    private void Finish(int exitCode)
    {
        running = false;
        if (exitCode == 0 && packageFolder != null && Directory.Exists(packageFolder)) {
            resultFolder = Path.GetDirectoryName(packageFolder);
            ready = true;
            SetStatus("转换完成，已生成 EXE 安装包和 Navdata。",Color.SeaGreen);
        } else {
            string error = "转换失败，请查看日志。";
            if (log.Text.Contains("PACK_FAILED=")) {
                ready = resultFolder != null && Directory.Exists(resultFolder);
                error = "Navdata 已生成，EXE 打包失败，请查看日志。";
            } else if (log.Text.Contains("EACCES") || log.Text.Contains("EPERM"))
                error = "无法读写文件，请检查权限或更改输出目录。";
            else if (log.Text.Contains("SQLite") || log.Text.Contains("no such table") ||
                     log.Text.Contains("not a database") || log.Text.Contains("Fenix V3"))
                error = "无法读取数据库，请检查 Fenix V3 文件。";
            SetStatus(error,Color.Firebrick);
        }
        RefreshButtons();
        ShowDestination();
    }
}
