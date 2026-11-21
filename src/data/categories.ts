import type { Category } from '../types/resource'

export const categories: Category[] = [
  {
    id: 'frontend',
    name: '前端开发',
    description: '框架、样式与工程化相关的文档和文章。',
    accent: 'indigo',
  },
  {
    id: 'design',
    name: '设计灵感',
    description: '界面、排版、动效与设计系统参考。',
    accent: 'violet',
  },
  {
    id: 'learning',
    name: '学习资料',
    description: '课程、教程与系统性的知识整理。',
    accent: 'emerald',
  },
  {
    id: 'tools',
    name: '效率工具',
    description: '日常使用的软件、服务与自动化工具。',
    accent: 'amber',
  },
  {
    id: 'reading',
    name: '阅读清单',
    description: '值得慢慢读完的长文、博客与专栏。',
    accent: 'sky',
  },
  {
    id: 'media',
    name: '影音素材',
    description: '视频、播客与可复用的图片素材。',
    accent: 'rose',
  },
]