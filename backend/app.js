
const express = require('express');
const mysql = require('mysql2/promise');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config();

const app = express();

const PORT = process.env.PORT || 4545;
const IP = process.env.IP || '0.0.0.0';

if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET em falta.');
if (!process.env.SUPABASE_URL || !process.env.SUPABASE_KEY) throw new Error('Credenciais Supabase em falta.');
if (!process.env.MYSQL_HOST || !process.env.MYSQL_USER || !process.env.MYSQL_DATABASE) throw new Error('Configurações MySQL em falta.');

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

app.use(express.static(
    path.join(__dirname, '../rewindmobile1/build/web')
));

const db = mysql.createPool({
    host: process.env.MYSQL_HOST,
    user: process.env.MYSQL_USER,
    password: process.env.MYSQL_PASSWORD,
    database: process.env.MYSQL_DATABASE,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_KEY
);

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 50 * 1024 * 1024
    }
});

const asyncHandler = fn => (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);

const query = async (sql, params = []) => {
    const [results] = await db.execute(sql, params);
    return results;
};

const gerarToken = utilizador => {
    return jwt.sign(
        {
            id: utilizador.id,
            email: utilizador.email,
            role: utilizador.role || 'user'
        },
        process.env.JWT_SECRET,
        { expiresIn: '7d' }
    );
};

const verificarToken = (req, res, next) => {
    const authorization = req.headers.authorization;

    if (!authorization || !authorization.startsWith('Bearer ')) {
        return res.status(401).json({
            erro: 'Autenticação necessária.'
        });
    }

    try {
        req.user = jwt.verify(
            authorization.split(' ')[1],
            process.env.JWT_SECRET
        );
        next();
    } catch {
        res.status(401).json({
            erro: 'Token inválido ou expirado.'
        });
    }
};

const verificarAdmin = (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({
            erro: 'Não tens permissões de administrador.'
        });
    }

    next();
};

const verificarProprietario = (req, res, next) => {
    if (
        String(req.user.id) !== String(req.params.id) &&
        req.user.role !== 'admin'
    ) {
        return res.status(403).json({
            erro: 'Não tens permissão para esta operação.'
        });
    }

    next();
};

app.get('/api/status', asyncHandler(async (req, res) => {
    await db.query('SELECT 1');

    res.json({
        mensagem: 'ReWind API está online!',
        mysql: 'Ligado',
        supabase: 'Configurado'
    });
}));

app.get('/utilizador',
    verificarToken,
    verificarAdmin,
    asyncHandler(async (req, res) => {
        const results = await query(
            'SELECT id, nome, email, role FROM utilizador'
        );

        res.json(results);
    })
);

const registarUtilizador = asyncHandler(async (req, res) => {
    const { Nome, Email, PalavraPasse } = req.body;

    if (!Nome || !Email || !PalavraPasse) {
        return res.status(400).json({
            erro: 'Preenche todos os campos.'
        });
    }

    if (String(PalavraPasse).length < 8) {
        return res.status(400).json({
            erro: 'A palavra-passe deve ter pelo menos 8 caracteres.'
        });
    }

    const passwordHash = await bcrypt.hash(PalavraPasse, 12);

    const result = await query(
        'INSERT INTO utilizador (nome, email, password) VALUES (?, ?, ?)',
        [Nome, Email, passwordHash]
    );

    res.status(201).json({
        id: result.insertId,
        nome: Nome,
        email: Email,
        mensagem: 'Utilizador registado com sucesso.'
    });
});

app.post('/utilizador', registarUtilizador);
app.post('/api/auth/registar', registarUtilizador);

app.get('/utilizador/:id',
    verificarToken,
    verificarProprietario,
    asyncHandler(async (req, res) => {
        const results = await query(
            'SELECT id, nome, email, role FROM utilizador WHERE id = ?',
            [req.params.id]
        );

        if (!results.length) {
            return res.status(404).json({
                erro: 'Utilizador não encontrado.'
            });
        }

        res.json(results[0]);
    })
);

app.delete('/utilizador/:id',
    verificarToken,
    verificarProprietario,
    asyncHandler(async (req, res) => {
        const result = await query(
            'DELETE FROM utilizador WHERE id = ?',
            [req.params.id]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                erro: 'Utilizador não encontrado.'
            });
        }

        res.json({
            mensagem: 'Utilizador eliminado com sucesso.'
        });
    })
);

app.post('/admin',
    verificarToken,
    verificarAdmin,
    asyncHandler(async (req, res) => {
        const { Nome, Email, Palavra, role } = req.body;

        if (!Nome || !Email || !Palavra) {
            return res.status(400).json({
                erro: 'Preenche todos os campos.'
            });
        }

        if (Palavra.length < 8) {
            return res.status(400).json({
                erro: 'A palavra-passe deve ter pelo menos 8 caracteres.'
            });
        }

        const passwordHash = await bcrypt.hash(Palavra, 12);

        const result = await query(
            'INSERT INTO utilizador (nome, email, password, role) VALUES (?, ?, ?, ?)',
            [Nome, Email, passwordHash, role || 'admin']
        );

        res.status(201).json({
            id: result.insertId,
            nome: Nome,
            email: Email,
            role: role || 'admin'
        });
    })
);

app.get('/album', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM album');
    res.json(results);
}));

app.get('/favoritos',
    verificarToken,
    asyncHandler(async (req, res) => {
        const results = await query('SELECT * FROM favoritos');
        res.json(results);
    })
);

app.get('/historico_reproducao',
    verificarToken,
    asyncHandler(async (req, res) => {
        const results = await query('SELECT * FROM historico_reproducao');
        res.json(results);
    })
);

app.get('/artista', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM artista');
    res.json(results);
}));

app.get('/musica', asyncHandler(async (req, res) => {
    const { data, error } = await supabase
        .from('musica')
        .select('*');

    if (error) {
        return res.status(500).json({
            erro: error.message
        });
    }

    res.json(data);
}));

app.post('/musica',
    verificarToken,
    verificarAdmin,
    upload.single('ficheiro'),
    asyncHandler(async (req, res) => {
        let nomeFicheiro;

        try {
            const { titulo, duracao } = req.body;
            const ficheiro = req.file;

            if (!titulo || !titulo.trim()) {
                return res.status(400).json({
                    erro: 'O título da música é obrigatório.'
                });
            }

            if (!ficheiro) {
                return res.status(400).json({
                    erro: 'Nenhum ficheiro de áudio enviado.'
                });
            }

            const tiposPermitidos = [
                'audio/mpeg',
                'audio/mp4',
                'audio/wav',
                'audio/ogg',
                'audio/aac',
                'audio/flac',
                'audio/x-wav'
            ];

            if (!tiposPermitidos.includes(ficheiro.mimetype)) {
                return res.status(400).json({
                    erro: 'Formato de áudio não permitido.'
                });
            }

            const extensao = path.extname(
                ficheiro.originalname
            ).toLowerCase();

            nomeFicheiro = `${crypto.randomUUID()}${extensao}`;

            const { error: uploadError } = await supabase.storage
                .from('musicas')
                .upload(nomeFicheiro, ficheiro.buffer, {
                    contentType: ficheiro.mimetype,
                    upsert: false
                });

            if (uploadError) throw uploadError;

            const { data: urlData } = supabase.storage
                .from('musicas')
                .getPublicUrl(nomeFicheiro);

            const { data, error: dbError } = await supabase
                .from('musica')
                .insert({
                    titulo: titulo.trim(),
                    Ficheiro_Audio: urlData.publicUrl,
                    duracao: duracao || null
                })
                .select();

            if (dbError) throw dbError;

            res.status(201).json({
                mensagem: 'Música adicionada com sucesso.',
                musica: data[0]
            });

        } catch (err) {
            if (nomeFicheiro) {
                await supabase.storage
                    .from('musicas')
                    .remove([nomeFicheiro]);
            }

            throw err;
        }
    })
);

app.get('/genero', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM genero');
    res.json(results);
}));

app.get('/playlist', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM playlist');
    res.json(results);
}));

app.post('/playlist',
    verificarToken,
    asyncHandler(async (req, res) => {
        const { nome, utilizador_id } = req.body;

        if (!nome || !utilizador_id) {
            return res.status(400).json({
                erro: 'Nome e utilizador são obrigatórios.'
            });
        }

        if (String(req.user.id) !== String(utilizador_id) &&
            req.user.role !== 'admin') {
            return res.status(403).json({
                erro: 'Não podes criar playlists para outro utilizador.'
            });
        }

        const result = await query(
            'INSERT INTO playlist (nome, utilizador_id) VALUES (?, ?)',
            [nome, utilizador_id]
        );

        res.status(201).json({
            id: result.insertId,
            nome,
            utilizador_id
        });
    })
);

app.get('/musica_artista', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM musica_artista');
    res.json(results);
}));

app.get('/musica_genero', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM musica_genero');
    res.json(results);
}));

app.get('/musica_letra_sincronizada', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM musica_letra_sincronizada');
    res.json(results);
}));

app.get('/musicas_queue', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM musicas_queue');
    res.json(results);
}));

app.get('/playlist_musica', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM playlist_musica');
    res.json(results);
}));

app.get('/seguidor_artista', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM seguidor_artista');
    res.json(results);
}));

app.put('/seguidor_artista',
    verificarToken,
    asyncHandler(async (req, res) => {
        const {
            Utilizador_idUtilizador,
            Artista_idArtista,
            Data_Seguido
        } = req.body;

        if (!Utilizador_idUtilizador || !Artista_idArtista) {
            return res.status(400).json({
                erro: 'Utilizador e artista são obrigatórios.'
            });
        }

        if (String(req.user.id) !== String(Utilizador_idUtilizador) &&
            req.user.role !== 'admin') {
            return res.status(403).json({
                erro: 'Não podes seguir artistas por outro utilizador.'
            });
        }

        const data = Data_Seguido || new Date();

        await query(
            'INSERT INTO seguidor_artista (Utilizador_idUtilizador, Artista_idArtista, Data_Seguido) VALUES (?, ?, ?)',
            [Utilizador_idUtilizador, Artista_idArtista, data]
        );

        res.status(201).json({
            Utilizador_idUtilizador,
            Artista_idArtista,
            Data_Seguido: data
        });
    })
);

app.delete('/seguidor_artista/:utilizadorId/:artistaId',
    verificarToken,
    asyncHandler(async (req, res) => {
        const { utilizadorId, artistaId } = req.params;

        if (String(req.user.id) !== String(utilizadorId) &&
            req.user.role !== 'admin') {
            return res.status(403).json({
                erro: 'Não podes alterar os seguidores de outro utilizador.'
            });
        }

        const result = await query(
            'DELETE FROM seguidor_artista WHERE Utilizador_idUtilizador = ? AND Artista_idArtista = ?',
            [utilizadorId, artistaId]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                mensagem: 'Registo não encontrado.'
            });
        }

        res.json({
            mensagem: 'Deixou de seguir o artista com sucesso.'
        });
    })
);

app.get('/seguidor_utilizador', asyncHandler(async (req, res) => {
    const results = await query('SELECT * FROM seguidor_utilizador');
    res.json(results);
}));

app.post('/seguidor_utilizador',
    verificarToken,
    asyncHandler(async (req, res) => {
        const { idSeguidor, idSeguido, Data_Seguido } = req.body;

        if (!idSeguidor || !idSeguido) {
            return res.status(400).json({
                erro: 'Os dois utilizadores são obrigatórios.'
            });
        }

        if (String(req.user.id) !== String(idSeguidor) &&
            req.user.role !== 'admin') {
            return res.status(403).json({
                erro: 'Não podes seguir utilizadores por outra conta.'
            });
        }

        const data = Data_Seguido || new Date();

        const result = await query(
            'INSERT INTO seguidor_utilizador (idSeguidor, idSeguido, Data_Seguido) VALUES (?, ?, ?)',
            [idSeguidor, idSeguido, data]
        );

        res.status(201).json({
            id: result.insertId,
            idSeguidor,
            idSeguido,
            Data_Seguido: data
        });
    })
);

app.delete('/seguidor_utilizador/:idSeguidor/:idSeguido',
    verificarToken,
    asyncHandler(async (req, res) => {
        const { idSeguidor, idSeguido } = req.params;

        if (String(req.user.id) !== String(idSeguidor) &&
            req.user.role !== 'admin') {
            return res.status(403).json({
                erro: 'Não podes alterar os seguidores de outro utilizador.'
            });
        }

        const result = await query(
            'DELETE FROM seguidor_utilizador WHERE idSeguidor = ? AND idSeguido = ?',
            [idSeguidor, idSeguido]
        );

        if (!result.affectedRows) {
            return res.status(404).json({
                mensagem: 'Registo não encontrado.'
            });
        }

        res.json({
            mensagem: 'Deixou de seguir o utilizador com sucesso.'
        });
    })
);

app.post('/api/auth/login', asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            erro: 'Email e palavra-passe são obrigatórios.'
        });
    }

    const results = await query(
        'SELECT * FROM utilizador WHERE email = ?',
        [email]
    );

    if (!results.length) {
        return res.status(401).json({
            erro: 'Credenciais inválidas.'
        });
    }

    const utilizador = results[0];
    const passwordGuardada = utilizador.password || utilizador.PalavraPasse;

    let passwordValida = false;

    if (passwordGuardada) {
        if (passwordGuardada.startsWith('$2')) {
            passwordValida = await bcrypt.compare(
                password,
                passwordGuardada
            );
        } else {
            passwordValida = password === passwordGuardada;

            if (passwordValida) {
                const novoHash = await bcrypt.hash(password, 12);

                await query(
                    'UPDATE utilizador SET password = ? WHERE id = ?',
                    [novoHash, utilizador.id]
                );
            }
        }
    }

    if (!passwordValida) {
        return res.status(401).json({
            erro: 'Credenciais inválidas.'
        });
    }

    const utilizadorId = utilizador.id || utilizador.idUtilizador;

    const dadosUtilizador = {
        id: utilizadorId,
        nome: utilizador.nome || utilizador.Nome,
        email: utilizador.email || utilizador.Email,
        role: utilizador.role || 'user'
    };

    const token = gerarToken(dadosUtilizador);

    res.json({
        mensagem: 'Login efetuado com sucesso.',
        token,
        utilizador: dadosUtilizador
    });
}));

app.post('/api/auth/adminlogin', asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            erro: 'Email e palavra-passe são obrigatórios.'
        });
    }

    const results = await query(
        'SELECT * FROM utilizador WHERE email = ? AND role = ?',
        [email, 'admin']
    );

    if (!results.length) {
        return res.status(401).json({
            erro: 'Credenciais inválidas ou sem permissões de administrador.'
        });
    }

    const utilizador = results[0];
    const passwordGuardada = utilizador.password || utilizador.PalavraPasse;

    let passwordValida = false;

    if (passwordGuardada) {
        if (passwordGuardada.startsWith('$2')) {
            passwordValida = await bcrypt.compare(
                password,
                passwordGuardada
            );
        } else {
            passwordValida = password === passwordGuardada;

            if (passwordValida) {
                const novoHash = await bcrypt.hash(password, 12);

                await query(
                    'UPDATE utilizador SET password = ? WHERE id = ?',
                    [novoHash, utilizador.id]
                );
            }
        }
    }

    if (!passwordValida) {
        return res.status(401).json({
            erro: 'Credenciais inválidas ou sem permissões de administrador.'
        });
    }

    const dadosUtilizador = {
        id: utilizador.id || utilizador.idUtilizador,
        nome: utilizador.nome || utilizador.Nome,
        email: utilizador.email || utilizador.Email,
        role: 'admin'
    };

    res.json({
        mensagem: 'Login de administrador efetuado com sucesso.',
        token: gerarToken(dadosUtilizador),
        utilizador: dadosUtilizador
    });
}));

app.get('/api/auth/me',
    verificarToken,
    asyncHandler(async (req, res) => {
        const results = await query(
            'SELECT id, nome, email, role FROM utilizador WHERE id = ?',
            [req.user.id]
        );

        if (!results.length) {
            return res.status(404).json({
                erro: 'Utilizador não encontrado.'
            });
        }

        res.json(results[0]);
    })
);

app.post('/api/auth/esqueci-password', asyncHandler(async (req, res) => {
    const { email } = req.body;

    if (!email) {
        return res.status(400).json({
            erro: 'Indica o teu email.'
        });
    }

    const results = await query(
        'SELECT id FROM utilizador WHERE email = ?',
        [email]
    );

    res.json({
        mensagem: 'Se o email estiver registado, receberás instruções para recuperar a conta.'
    });
}));

app.use((err, req, res, next) => {
    console.error(err);

    if (err instanceof multer.MulterError) {
        return res.status(400).json({
            erro: err.code === 'LIMIT_FILE_SIZE'
                ? 'O ficheiro excede o limite de 50 MB.'
                : err.message
        });
    }

    res.status(500).json({
        erro: 'Ocorreu um erro no servidor.',
        detalhes: process.env.NODE_ENV === 'development'
            ? err.message
            : undefined
    });
});

app.listen(PORT, IP, () => {
    console.log(`ReWind API a correr na porta ${PORT}`);
});

process.on('SIGINT', async () => {
    await db.end();
    process.exit(0);
});

process.on('SIGTERM', async () => {
    await db.end();
    process.exit(0);
});
