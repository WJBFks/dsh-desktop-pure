using System;
using System.IO;
using System.IO.Pipes;
using System.Text;

// OpenSSH launches this executable directly. No shell interprets the prompt
// or the reply. The only stdout consumer is the requesting SSH process.
class PureAskpass {
    static int Main(string[] args) {
        try {
            if (args.Length != 1 || !String.IsNullOrEmpty(Environment.GetEnvironmentVariable("SSH_ASKPASS_PROMPT"))) return 1;
            var name = Environment.GetEnvironmentVariable("PURE_ASKPASS_PIPE");
            var ticket = Environment.GetEnvironmentVariable("PURE_ASKPASS_TICKET");
            using (var pipe = new NamedPipeClientStream(".", name, PipeDirection.InOut)) {
                pipe.Connect(5000);
                var request = Encoding.UTF8.GetBytes(ticket + " " + Convert.ToBase64String(Encoding.UTF8.GetBytes(args[0])) + "\n");
                pipe.Write(request, 0, request.Length);
                var answer = new StreamReader(pipe, Encoding.UTF8).ReadLine();
                if (String.IsNullOrEmpty(answer)) return 1;
                var bytes = Encoding.UTF8.GetBytes(answer + "\n");
                Console.OpenStandardOutput().Write(bytes, 0, bytes.Length);
            }
            return 0;
        } catch { return 1; }
    }
}
