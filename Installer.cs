using System;
using System.IO;
using System.IO.Compression;
using System.Drawing;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Security.Cryptography;
using Microsoft.Win32;
using System.Reflection;
using System.Threading;
[assembly: AssemblyTitle("Fenix V3 to FSiPanel · 导航数据安装")]
[assembly: AssemblyProduct("Fenix V3 to FSiPanel")]
[assembly: AssemblyVersion("1.0.0.0")]

internal sealed class Payload {
    internal readonly string Cycle, Period;
    readonly string file;
    readonly string digest;
    static readonly string[] Files = {"cycle.json","cycle_info.txt","fsipanel.rom","ints.txt","navs.txt","stars.txt"};
    internal Payload(string path) {
        file = Path.GetFullPath(path);
        using(var stream = File.OpenRead(file)) {
            const int length = 9+4+1+21+1+64;
            stream.Seek(-length,SeekOrigin.End);
            byte[] bytes = new BinaryReader(stream).ReadBytes(length);
            var match = Regex.Match(Encoding.ASCII.GetString(bytes),@"^FSINAV01\|(\d{4})\|(\d{4}-\d\d-\d\d/\d{4}-\d\d-\d\d)\|([0-9a-f]{64})$");
            if(!match.Success)throw new InvalidDataException("安装包不完整，请重新生成。");
            Cycle=match.Groups[1].Value;
            Period=match.Groups[2].Value.Replace("/", "  至  ");
            digest=match.Groups[3].Value;
        }
    }
    internal static string Destination(string selected) {
        if(String.IsNullOrWhiteSpace(selected)||!Path.IsPathRooted(selected.Trim()))
            throw new IOException("请选择完整的 FSiPanel 安装路径。");
        var dir=new DirectoryInfo(selected.Trim());
        if(dir.Parent==null)throw new IOException("请勿选择磁盘根目录。");
        string dest=dir.Name.Equals("Navdata",StringComparison.OrdinalIgnoreCase)?dir.FullName:Path.Combine(dir.FullName,"Navdata");
        if(File.Exists(Path.Combine(dir.FullName,"fsipanel.rom"))&&!dir.Name.Equals("Navdata",StringComparison.OrdinalIgnoreCase))
            throw new IOException("所选目录已包含导航数据。请选择 FSiPanel 主目录或名为 Navdata 的目录。");
        return dest;
    }
    static void CheckTarget(string dest,bool allowBackup) {
        if(File.Exists(dest))throw new IOException("安装位置存在同名文件。");
        if(!Directory.Exists(dest))return;
        if(!allowBackup)throw new IOException("目标目录已存在，请重新确认。");
        if((File.GetAttributes(dest)&FileAttributes.ReparsePoint)!=0)
            throw new IOException("目标为目录链接，请选择实际目录。");
        if(Directory.GetFileSystemEntries(dest).Length!=0&&!File.Exists(Path.Combine(dest,"fsipanel.rom")))
            throw new IOException("目标 Navdata 中已有其他内容，未发现 fsipanel.rom。为防止误替换，请另选目录。");
    }
    // A null target performs the same checks and decompression without writing.
    internal string Run(string selected,bool allowBackup,Action<int,string> progress) {
        string dest=selected==null?null:Destination(selected), stage=null, backup=null;
        if(dest!=null)CheckTarget(dest,allowBackup);
        var buf=new byte[1024*256];
        using(var stream=File.OpenRead(file)) {
            long limit=stream.Length-64;
            using(var sha=SHA256.Create()) {
                int last=-1;
                while(stream.Position<limit) {
                    int n=stream.Read(buf,0,(int)Math.Min(buf.Length,limit-stream.Position));
                    if(n<=0)throw new EndOfStreamException();
                    sha.TransformBlock(buf,0,n,buf,0);
                    int pct=(int)(stream.Position*20/limit);
                    if(pct!=last){last=pct;progress(pct,"正在校验安装包…");}
                }
                sha.TransformFinalBlock(buf,0,0);
                if(BitConverter.ToString(sha.Hash).Replace("-","").ToLowerInvariant()!=digest)
                    throw new InvalidDataException("安装包校验失败。请重新生成安装包。");
            }
            stream.Position=0;
            try {
                using(var zip=new ZipArchive(stream,ZipArchiveMode.Read,true)) {
                    if(zip.Entries.Count!=Files.Length)throw new InvalidDataException("安装文件数量错误。");
                    long total=0,done=0;
                    foreach(string name in Files) {
                        var entry=zip.GetEntry("Navdata/"+name);
                        if(entry==null||entry.Length<=0||entry.Length>=uint.MaxValue)throw new InvalidDataException("数据文件异常  "+name);
                        total+=entry.Length;
                    }
                    if(dest!=null) {
                        string parent=Path.GetDirectoryName(dest);
                        Directory.CreateDirectory(parent);
                        string tmp=Path.Combine(parent,".fsinav-"+Guid.NewGuid().ToString("N"));
                        Directory.CreateDirectory(tmp);
                        stage=tmp;
                    }
                    foreach(string name in Files) {
                        var entry=zip.GetEntry("Navdata/"+name);
                        long written=0;
                        int last=-1;
                        using(var input=entry.Open())
                        using(Stream output=stage==null?Stream.Null:new FileStream(Path.Combine(stage,name),FileMode.CreateNew,FileAccess.Write,FileShare.None)){
                            int n;
                            while((n=input.Read(buf,0,buf.Length))>0) {
                                written+=n;done+=n;
                                if(written>entry.Length)throw new InvalidDataException(name);
                                output.Write(buf,0,n);
                                int pct=20+(int)(done*78/total);
                                if(pct!=last){last=pct;progress(pct,(stage==null?"正在检查  ":"正在解压  ")+name);}
                            }
                            if(written!=entry.Length)throw new InvalidDataException("文件长度不符  "+name);
                        }
                    }
                }
                if(dest!=null) {
                    progress(99,"正在切换导航数据库…");
                    CheckTarget(dest,allowBackup);
                    if(Directory.Exists(dest)) {
                        backup=dest+".backup-"+DateTime.Now.ToString("yyyyMMdd-HHmmss")+"-"+Guid.NewGuid().ToString("N").Substring(0,6);
                        Directory.Move(dest,backup);
                    }
                    try{Directory.Move(stage,dest);stage=null;}
                    catch {
                        if(backup!=null) {
                            try{Directory.Move(backup,dest);}
                            catch{throw new IOException("切换失败。旧数据保存在以下目录，请手动恢复。\n"+backup);}
                        }
                        throw;
                    }
                }
                progress(100,"完成");
                return backup;
            } finally {
                if(stage!=null&&Directory.Exists(stage)) {
                    try {
                        foreach(string name in Files)File.Delete(Path.Combine(stage,name));
                        Directory.Delete(stage,false);
                    }catch{}
                }
            }
        }
    }
}

internal sealed class SetupWindow : Form {
    readonly TextBox folder=new TextBox();
    readonly Button browse=new Button(),install=new Button();
    readonly ProgressBar bar=new ProgressBar();
    readonly Label status=new Label(),hint=new Label();
    readonly Payload package;
    bool busy,finished;
    static string Existing(string value) {
        if(String.IsNullOrWhiteSpace(value))return null;
        string path=Environment.ExpandEnvironmentVariables(value.Trim().Trim('"'));
        if(File.Exists(path))path=Path.GetDirectoryName(path);
        return Directory.Exists(path)?path:null;
    }
    static string Detect() {
        try {
            var initial=Existing(Registry.GetValue(@"HKEY_CURRENT_USER\Software\FSiPanel","AppPath",null) as string);
            if(initial!=null)return initial;
        }catch{}
        foreach(var hive in new[]{RegistryHive.CurrentUser,RegistryHive.LocalMachine})
        foreach(var view in new[]{RegistryView.Registry64,RegistryView.Registry32})try {
            using(var root=RegistryKey.OpenBaseKey(hive,view))
            using(var apps=root.OpenSubKey(@"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall")){
                if(apps==null)continue;
                foreach(var key in apps.GetSubKeyNames())
                using(var app=apps.OpenSubKey(key)) {
                    if(app==null)continue;
                    string name=app.GetValue("DisplayName") as string;
                    if(name==null||!name.StartsWith("FSiPanel",StringComparison.OrdinalIgnoreCase))continue;
                    string path=Existing(app.GetValue("InstallLocation") as string);
                    if(path!=null)return path;
                }
            }
        }catch{}
        return "";
    }
    internal SetupWindow(Payload source) {
        package=source;
        Text="Fenix V3 to FSiPanel · 导航数据安装";
        Font=new Font("Microsoft YaHei UI",10F);
        AutoScaleMode=AutoScaleMode.Dpi;
        AutoScaleDimensions=new SizeF(96,96);
        ClientSize=new Size(598,370);
        BackColor=Color.White;
        FormBorderStyle=FormBorderStyle.FixedDialog;
        StartPosition=FormStartPosition.CenterScreen;
        MaximizeBox=false;
        var ink=Color.FromArgb(24,43,69);
        var muted=Color.FromArgb(79,99,121);
        var blue=Color.FromArgb(27,90,199);
        var title=new Label{Text="FSiPanel   ·   AIRAC "+package.Cycle,Font=new Font(Font.FontFamily,17F,FontStyle.Bold),ForeColor=ink};
        title.SetBounds(30,23,548,42);
        var period=new Label{Text="有效期    "+package.Period,ForeColor=muted};
        period.SetBounds(32,71,530,28);
        var label=new Label{Text="FSiPanel 安装目录",ForeColor=ink,Font=new Font(Font,FontStyle.Bold)};
        label.SetBounds(32,117,530,26);
        folder.SetBounds(34,148,432,30);
        folder.AccessibleName=label.Text;
        folder.Text=Detect();
        browse.SetBounds(476,145,88,32);browse.Text="浏览…";
        browse.FlatStyle=FlatStyle.System;
        browse.Click+=delegate{
            using(var dialog=new FolderBrowserDialog()){
                dialog.Description="请选择 FSiPanel 主目录或已有的 Navdata 目录。";
                if(Directory.Exists(folder.Text))dialog.SelectedPath=folder.Text;
                if(dialog.ShowDialog(this)==DialogResult.OK)folder.Text=dialog.SelectedPath;
            }
        };
        hint.SetBounds(32,188,535,48);hint.ForeColor=muted;
        hint.Text="安装前请关闭 FSiPanel。程序会创建 Navdata 文件夹，并自动备份已有的导航数据。";
        bar.SetBounds(34,247,530,9);bar.Style=ProgressBarStyle.Continuous;
        status.SetBounds(32,279,352,64);status.ForeColor=muted;status.AutoEllipsis=true;
        status.Text="Fenix V3 to FSiPanel  ·  仅供模拟飞行";
        install.SetBounds(406,277,158,46);install.Text="开始安装";
        install.ForeColor=Color.White;install.BackColor=blue;install.FlatStyle=FlatStyle.Flat;install.FlatAppearance.BorderSize=0;
        install.Click+=delegate{if(finished)Close();else Start();};
        Controls.AddRange(new Control[]{title,period,label,folder,browse,hint,bar,status,install});
        FormClosing+=delegate(object sender,FormClosingEventArgs e){if(busy)e.Cancel=true;};
    }
    void Start() {
        string choice=folder.Text,dir;
        try{dir=Payload.Destination(choice);}
        catch(Exception e){MessageBox.Show(this,e.Message,Text);return;}
        bool exists=Directory.Exists(dir);
        if(MessageBox.Show(this,"将导航数据安装到\n"+dir+(exists?"\n\n现有目录将改名备份，确认继续？":"\n\n确认继续？"),Text,
            MessageBoxButtons.OKCancel,MessageBoxIcon.Information,MessageBoxDefaultButton.Button2)!=DialogResult.OK)return;
        busy=true;folder.Enabled=browse.Enabled=install.Enabled=false;
        install.Text="安装中…";bar.Value=0;
        ThreadPool.QueueUserWorkItem(delegate{
            try{
                string backup=package.Run(choice,exists,delegate(int value,string message){
                    BeginInvoke((MethodInvoker)delegate{bar.Value=value;status.Text=message;});
                });
                BeginInvoke((MethodInvoker)delegate{
                    busy=false;finished=true;install.Enabled=true;install.Text="完成";
                    status.ForeColor=Color.SeaGreen;status.Text="已安装 AIRAC "+package.Cycle;
                    folder.Text=dir;
                    hint.Text="安装完成。现在可以启动 FSiPanel。";
                    if(backup!=null)MessageBox.Show(this,"已保留旧导航数据。\n"+backup,Text);
                });
            }catch(Exception ex){
                BeginInvoke((MethodInvoker)delegate{
                    busy=false;folder.Enabled=browse.Enabled=install.Enabled=true;install.Text="重新安装";
                    status.Text="安装失败，请检查目录和写入权限。";bar.Value=0;
                    MessageBox.Show(this,ex.Message,Text,MessageBoxButtons.OK,MessageBoxIcon.Warning);
                });
            }
        });
    }
    [STAThread]
    static int Main(string[] args) {
        try {
            var data=new Payload(Assembly.GetExecutingAssembly().Location);
            if(args.Length==1&&args[0]=="--verify"){data.Run(null,false,delegate{});return 0;}
            if(args.Length!=0)return 2;
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new SetupWindow(data));
            return 0;
        }catch(Exception ex){
            if(args.Length==0)MessageBox.Show(ex.Message,"FSiPanel",MessageBoxButtons.OK,MessageBoxIcon.Warning);
            return 1;
        }
    }
}
